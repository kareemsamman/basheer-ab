import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { findXServiceByRef, loadXServiceIdentities, mayUseXService, readXServicePolicy, remoteDatesMatch, xserviceFunctionUrl, xserviceNumber } from '../_shared/xserviceIdentity.ts';
import { externalPrice } from '../_shared/transferPrice.ts';
import { z } from 'npm:zod@3';

const ActionSchema = z.enum(['update', 'cancel', 'delete', 'transfer']);
const BodySchema = z.object({
  action: ActionSchema,
  policy_id: z.string().uuid().optional(),
  transfer_to_car: z.object({ car_number: z.string().min(1) }).passthrough().optional(),
  policies: z.array(z.object({ policy_id: z.string().uuid(), action: ActionSchema.optional(),
    // X finds the invoice by its id, so an incomplete client or car must not reject the whole batch.
    client: z.object({}).passthrough(),
    car: z.object({}).passthrough(),
    policy_details: z.object({}).passthrough(),
  })).min(1).max(500).optional(),
}).refine(body => Boolean(body.policy_id || body.policies), 'policy_id or policies required');

/**
 * Notify X-Service about policy lifecycle changes: cancel, delete, transfer, update.
 *
 * Body:
 * {
 *   action: "cancel" | "delete" | "transfer" | "update",
 *   policy_id: string,
 *   transfer_to_car?: { car_number: string, manufacturer?: string, model?: string, year?: number, color?: string }
 * }
 *
 * OR for batch delete (from delete-policy edge function using service role):
 * {
 *   action: "delete",
 *   policies: Array<{ policy_id, client, car, policy_details }>
 * }
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return new Response(JSON.stringify({ error: 'Service unavailable' }), {
    status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
  const supabase = createClient(supabaseUrl, serviceKey);

  try {
    if (!await mayUseXService(supabase, req, serviceKey)) return new Response(JSON.stringify({ error: 'غير مسموح' }), {
      status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
    const parsed = BodySchema.safeParse(await req.json());
    if (!parsed.success) return new Response(JSON.stringify({ error: parsed.error.flatten() }), {
      status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
    const body = parsed.data;
    const { action, policy_id, transfer_to_car, policies } = body;

    if (!action || (!policy_id && !policies)) {
      return new Response(JSON.stringify({ error: "action and policy_id (or policies) required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 1. Fetch xservice settings
    const { data: settings, error: settingsErr } = await supabase
      .from("xservice_settings")
      .select("*")
      .limit(1)
      .single();

    if (settingsErr || !settings || !settings.is_enabled) {
      return new Response(JSON.stringify({ skipped: true, reason: "sync disabled or not configured" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!settings.api_url || !settings.api_key) {
      return new Response(JSON.stringify({ skipped: true, reason: "API URL or key not set" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const syncUrl = xserviceFunctionUrl(settings.api_url, 'ab-sync-update');
    const ids = Array.isArray(policies) ? policies.map(p => p.policy_id) : policy_id ? [policy_id] : [];
    const identities = await loadXServiceIdentities(supabase, ids);

    // Batch mode (used by delete-policy edge function)
    if (policies && Array.isArray(policies)) {
      const results = [];
      for (const p of policies) {
        const identity = identities.get(p.policy_id) ?? await findXServiceByRef(settings.api_url, settings.api_key, p.policy_id);
        if (!identity) {
          // Never reached X, so there is nothing to change there.
          results.push({ policy_id: p.policy_id, ok: true, skipped: true });
          continue;
        }
        const payload = {
          api_key: settings.api_key,
          action: p.action || action,
          customer: p.client,
          car: p.car,
          policy: {
            ...p.policy_details,
            external_ref: p.policy_id,
            xservice_policy_id: identity.id,
            policy_number: await xserviceNumber(settings.api_url, identity),
          },
        };

        try {
          const resp = await fetch(syncUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          const respBody = await resp.json().catch(() => null);
          const ok = resp.ok && respBody?.success === true && respBody?.policy_id === identity.id;
          await logSync(supabase, p.policy_id, ok ? "success" : "failed", action, ok ? null : respBody?.error || 'X-Service invoice identity mismatch', payload, respBody);
          results.push({ policy_id: p.policy_id, ok, error: ok ? null : respBody?.error || `HTTP ${resp.status}` });
        } catch (err) {
          await logSync(supabase, p.policy_id, "failed", action, String(err), payload, null);
          results.push({ policy_id: p.policy_id, ok: false, error: String(err) });
        }
      }

      return new Response(JSON.stringify({ success: results.every(result => result.ok), results }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Single policy mode (cancel / transfer from frontend)
    if (!policy_id) {
      return new Response(JSON.stringify({ error: 'policy_id required for single policy mode' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const { data: policy, error: policyErr } = await supabase
      .from("policies")
      .select(`
        id, policy_type_parent, policy_number, start_date, end_date,
        insurance_price, payed_for_company, notes, car_id, client_id,
        road_service_id, accident_fee_service_id,
        transfer_fee_only, transferred_from_policy_id
      `)
      .eq("id", policy_id)
      .single();

    if (policyErr || !policy) {
      return new Response(JSON.stringify({ skipped: true, reason: "Policy not found" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Only sync service-type policies
    const policyType = policy.policy_type_parent;
    const shouldSync =
      (policyType === "ROAD_SERVICE" && settings.sync_road_service) ||
      (policyType === "ACCIDENT_FEE_EXEMPTION" && settings.sync_accident_fee);

    if (!shouldSync) {
      return new Response(JSON.stringify({ skipped: true, reason: "type not enabled for sync" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const identity = identities.get(policy_id) ?? await findXServiceByRef(settings.api_url, settings.api_key, policy_id);
    if (!identity) {
      if (action !== 'update') {
        return new Response(JSON.stringify({ success: true, skipped: true, reason: 'not on X-Service' }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      // Edited before it ever reached X (the first sync failed): send it now as a new policy.
      const created = await fetch(`${supabaseUrl}/functions/v1/sync-to-xservice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serviceKey}` },
        body: JSON.stringify({ policy_id }),
      });
      return new Response(await created.text(), {
        status: created.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Fetch client
    const { data: client } = await supabase
      .from("clients")
      .select("full_name, id_number, phone_number")
      .eq("id", policy.client_id)
      .single();

    // Fetch car
    let car = null;
    if (policy.car_id) {
      const { data: carData } = await supabase
        .from("cars")
        .select("car_number, car_type, manufacturer_name, model, year, color")
        .eq("id", policy.car_id)
        .single();
      car = carData;
    }

    // Fetch service name
    let serviceName = null;
    if (policy.road_service_id) {
      const { data: svc } = await supabase
        .from("road_services")
        .select("name_ar, name")
        .eq("id", policy.road_service_id)
        .single();
      serviceName = svc?.name_ar || svc?.name || null;
    }
    if (!serviceName && policy.accident_fee_service_id) {
      const { data: svc } = await supabase
        .from("accident_fee_services")
        .select("name_ar, name")
        .eq("id", policy.accident_fee_service_id)
        .single();
      serviceName = svc?.name_ar || svc?.name || null;
    }

    const serviceType = policyType === "ROAD_SERVICE" ? "road_service" : "accident_fee";

    const requestPayload: Record<string, unknown> = {
      api_key: settings.api_key,
      action,
      customer: {
        full_name: client?.full_name || "",
        id_number: client?.id_number || "",
        phone1: client?.phone_number || "",
      },
      car: {
        car_number: car?.car_number || "",
        car_type: car?.car_type || null,
        manufacturer: car?.manufacturer_name || "",
        model: car?.model || "",
        year: car?.year || null,
        color: car?.color || "",
      },
      policy: {
        service_type: serviceType,
        service_id: policy.road_service_id || policy.accident_fee_service_id || null,
        service_name: serviceName,
        external_ref: policy.id,
        xservice_policy_id: identity.id,
        policy_number: await xserviceNumber(settings.api_url, identity),
        start_date: policy.start_date,
        end_date: policy.end_date,
        // For "update" send the customer selling price (matches sync-to-xservice
        // create); a transferred invoice is closed at 0 because the new car gets its
        // own full invoice; other actions keep the company cost.
        sell_price: action === "transfer"
          ? 0
          : await externalPrice(supabase, policy, action === "update" ? "insurance_price" : "payed_for_company"),
        notes: policy.notes || "",
      },
    };

    if (action === "transfer" && transfer_to_car) {
      requestPayload.transfer_to_car = transfer_to_car;
    }

    console.log(`[notify-xservice-change] action=${action} policy=${policy_id} -> ${syncUrl}`);

    const response = await fetch(syncUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestPayload),
    });

    const responseBody = await response.json().catch(() => null);
    let success = response.ok && responseBody?.success === true && responseBody?.policy_id === identity.id;
    let syncError = success ? null : responseBody?.error || 'X-Service invoice identity mismatch';
    if (success && action === 'update') {
      const remoteAfter = responseBody?.start_date && responseBody?.end_date
        ? { id: responseBody.policy_id, start_date: responseBody.start_date, end_date: responseBody.end_date }
        : await readXServicePolicy(settings.api_url, identity);
      if (!remoteDatesMatch(remoteAfter, identity, policy)) {
        success = false;
        syncError = 'تم حفظ تواريخ CRM لكن X-Service لم يطبقها على الفاتورة الأصلية؛ يجب إصلاح تحديث تاريخ البداية في X-Service';
      }
    }

    await logSync(
      supabase,
      policy_id,
      success ? "success" : "failed",
      action,
      syncError,
      requestPayload,
      responseBody
    );

    return new Response(JSON.stringify({ success, error: syncError, xservice_response: responseBody }), {
      status: success ? 200 : 409,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[notify-xservice-change] Unexpected error:", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

async function logSync(
  supabase: any,
  policyId: string,
  status: string,
  action: string,
  errorMessage: string | null,
  requestPayload: any,
  responsePayload: any
) {
  try {
    await supabase.from("xservice_sync_log").insert({
      policy_id: policyId,
      status,
      error_message: errorMessage ? `[${action}] ${errorMessage}` : null,
      request_payload: { ...requestPayload, api_key: undefined },
      response_payload: responsePayload,
    });
  } catch (e) {
    console.error("[notify-xservice-change] Failed to log sync:", e);
  }
}
