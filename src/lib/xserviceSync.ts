import { supabase } from "@/integrations/supabase/client";

export type XServiceAction = "create" | "update" | "cancel" | "transfer";

/** supabase-js hides the body of a failed function call; this reads the real message. */
export async function functionErrorMessage(error: unknown, fallback: string): Promise<string> {
  const response = (error as { context?: unknown })?.context;
  if (response instanceof Response) {
    const body = await response.clone().json().catch(() => null);
    if (typeof body?.error === "string") return body.error;
    if (typeof body?.details === "string") return body.details;
  }
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Sends one policy change to X-Service. Returns null on success, or the reason it failed. */
export async function syncXService(
  action: XServiceAction,
  policyId: string,
  extra: Record<string, unknown> = {},
): Promise<string | null> {
  const fallback = "لم تتحدث فاتورة أكس";
  try {
    const { data, error } = action === "create"
      ? await supabase.functions.invoke("sync-to-xservice", { body: { policy_id: policyId } })
      : await supabase.functions.invoke("notify-xservice-change", { body: { action, policy_id: policyId, ...extra } });
    if (error) return await functionErrorMessage(error, fallback);
    if (data?.success === false || data?.error) return typeof data.error === "string" ? data.error : fallback;
    return null;
  } catch (error) {
    return await functionErrorMessage(error, fallback);
  }
}
