-- Transferring a policy to another car opens a new file instead of copying the price.
--
-- Until now the new policy got the full price, company cost and profit again, and
-- the payments moved to it. Now:
--   * the original keeps its price, payments, company cost, profit and debt
--     (policies.transfer_keeps_balance);
--   * the new policy starts at price 0 and only carries what the transfer itself
--     costs (policies.transfer_fee_only): the transfer fee in office_commission, the
--     price difference (e.g. comprehensive moved to a more expensive car) in
--     insurance_price, and what the company gets out of both in payed_for_company.
-- Policies transferred before this migration keep both flags false and are counted
-- exactly as before.

ALTER TABLE public.policies
  ADD COLUMN IF NOT EXISTS transfer_keeps_balance boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS transfer_fee_only boolean NOT NULL DEFAULT false;

ALTER TABLE public.policy_transfers
  ADD COLUMN IF NOT EXISTS fee_company numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fee_profit numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS difference_customer numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS difference_company numeric NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.policies.transfer_keeps_balance IS
  'Transferred original that still holds its own price, payments, company cost and debt';
COMMENT ON COLUMN public.policies.transfer_fee_only IS
  'Policy opened by a transfer: holds only the transfer fee and price difference, never the original price';

-- ---------------------------------------------------------------------------
-- The transfer itself, in one transaction
-- ---------------------------------------------------------------------------
-- p_charged_policy_id: the transferred policy whose new file carries the money.
-- p_difference_type:
--   none          - no price difference
--   customer_pays - the customer owes p_difference_customer, of which the company
--                   gets p_difference_company
--   refund        - the customer gets p_difference_customer back and the company
--                   returns p_difference_company
CREATE OR REPLACE FUNCTION public.transfer_policies(
  p_policy_ids uuid[],
  p_charged_policy_id uuid,
  p_to_car_id uuid,
  p_transfer_date date,
  p_fee_company numeric DEFAULT 0,
  p_fee_profit numeric DEFAULT 0,
  p_difference_type text DEFAULT 'none',
  p_difference_customer numeric DEFAULT 0,
  p_difference_company numeric DEFAULT 0,
  p_collected boolean DEFAULT false,
  p_note text DEFAULT NULL,
  p_difference_note text DEFAULT NULL
)
RETURNS TABLE(old_policy_id uuid, new_policy_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_old public.policies%ROWTYPE;
  v_to_car public.cars%ROWTYPE;
  v_from_car_number text;
  v_client_id uuid;
  v_broker_name text;
  v_group_id uuid;
  v_new_id uuid;
  v_charged boolean;
  v_fee numeric := COALESCE(p_fee_company, 0) + COALESCE(p_fee_profit, 0);
  v_diff_customer numeric := CASE WHEN p_difference_type = 'none' THEN 0 ELSE COALESCE(p_difference_customer, 0) END;
  v_diff_company numeric := CASE WHEN p_difference_type = 'none' THEN 0 ELSE COALESCE(p_difference_company, 0) END;
  v_price numeric;       -- price difference the customer owes
  v_company_due numeric; -- negative when the company owes us back
  v_profit numeric;
  v_count integer := 0;
BEGIN
  IF NOT is_active_user(v_uid) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF COALESCE(array_length(p_policy_ids, 1), 0) = 0 OR p_transfer_date IS NULL
     OR p_charged_policy_id IS NULL OR NOT (p_charged_policy_id = ANY(p_policy_ids)) THEN
    RAISE EXCEPTION 'بيانات النقل ناقصة';
  END IF;
  IF p_difference_type IS NULL OR p_difference_type NOT IN ('none', 'customer_pays', 'refund') THEN
    RAISE EXCEPTION 'نوع فرق السعر غير صحيح';
  END IF;
  IF COALESCE(p_fee_company, 0) < 0 OR COALESCE(p_fee_profit, 0) < 0
     OR v_diff_customer < 0 OR v_diff_company < 0 THEN
    RAISE EXCEPTION 'المبالغ يجب أن لا تكون سالبة';
  END IF;

  SELECT * INTO v_to_car FROM public.cars WHERE id = p_to_car_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'السيارة المختارة غير موجودة';
  END IF;

  v_price := CASE WHEN p_difference_type = 'customer_pays' THEN v_diff_customer ELSE 0 END;
  v_company_due := COALESCE(p_fee_company, 0)
    + CASE p_difference_type WHEN 'customer_pays' THEN v_diff_company WHEN 'refund' THEN -v_diff_company ELSE 0 END;
  v_profit := COALESCE(p_fee_profit, 0)
    + CASE p_difference_type
        WHEN 'customer_pays' THEN v_diff_customer - v_diff_company
        WHEN 'refund' THEN v_diff_company - v_diff_customer
        ELSE 0 END;

  IF array_length(p_policy_ids, 1) > 1 THEN
    INSERT INTO public.policy_groups (client_id, car_id, name)
    VALUES (v_to_car.client_id, p_to_car_id, 'باقة محولة - ' || COALESCE(v_to_car.car_number, ''))
    RETURNING id INTO v_group_id;
  END IF;

  FOR v_old IN
    SELECT * FROM public.policies WHERE id = ANY(p_policy_ids) ORDER BY created_at, id FOR UPDATE
  LOOP
    v_count := v_count + 1;
    IF NOT can_access_branch(v_uid, v_old.branch_id) THEN
      RAISE EXCEPTION 'Not authorized';
    END IF;
    IF COALESCE(v_old.transferred, false) THEN
      RAISE EXCEPTION 'هذه الوثيقة محولة مسبقاً - حدّث الصفحة';
    END IF;
    IF v_old.deleted_at IS NOT NULL OR COALESCE(v_old.cancelled, false) THEN
      RAISE EXCEPTION 'لا يمكن تحويل وثيقة ملغاة أو محذوفة';
    END IF;
    IF v_old.client_id IS DISTINCT FROM v_to_car.client_id THEN
      RAISE EXCEPTION 'السيارة المختارة ليست لنفس العميل';
    END IF;
    IF v_old.car_id IS NULL THEN
      RAISE EXCEPTION 'الوثيقة غير مرتبطة بسيارة';
    END IF;
    IF v_old.car_id = p_to_car_id THEN
      RAISE EXCEPTION 'الوثيقة مسجلة على هذه السيارة أصلاً';
    END IF;
    IF p_transfer_date > v_old.end_date THEN
      RAISE EXCEPTION 'تاريخ التحويل بعد انتهاء الوثيقة';
    END IF;

    v_client_id := v_old.client_id;
    v_charged := v_old.id = p_charged_policy_id;
    SELECT car_number INTO v_from_car_number FROM public.cars WHERE id = v_old.car_id;
    v_broker_name := NULL;
    IF v_old.broker_id IS NOT NULL THEN
      SELECT name INTO v_broker_name FROM public.brokers WHERE id = v_old.broker_id;
    END IF;

    -- The original keeps its money; only its period and status change
    UPDATE public.policies
    SET transferred = true,
        transfer_keeps_balance = true,
        end_date = p_transfer_date,
        transferred_to_car_number = v_to_car.car_number,
        updated_at = now()
    WHERE id = v_old.id;

    -- The broker deal stays on the original: the fee and the difference are the
    -- customer's own debt, and broker policies are never counted as customer debt
    INSERT INTO public.policies (
      client_id, car_id, company_id, policy_type_parent, policy_type_child, policy_number,
      start_date, end_date, insurance_price, office_commission, payed_for_company, profit,
      is_under_24, category_id, branch_id, road_service_id, accident_fee_service_id,
      transferred_car_number, transferred_from_policy_id, transfer_fee_only, group_id,
      notes, created_by_admin_id
    ) VALUES (
      v_old.client_id, p_to_car_id, v_old.company_id, v_old.policy_type_parent, v_old.policy_type_child, v_old.policy_number,
      p_transfer_date, v_old.end_date,
      -- ELZAMI's price is paid to the company directly and never collected by the
      -- office, so on an ELZAMI file everything goes in as office commission
      CASE WHEN v_charged AND v_old.policy_type_parent <> 'ELZAMI' THEN v_price ELSE 0 END,
      CASE WHEN NOT v_charged THEN 0
           WHEN v_old.policy_type_parent = 'ELZAMI' THEN v_fee + v_price
           ELSE v_fee END,
      CASE WHEN v_charged THEN v_company_due ELSE 0 END,
      CASE WHEN v_charged THEN v_profit ELSE 0 END,
      v_old.is_under_24, v_old.category_id, v_old.branch_id, v_old.road_service_id, v_old.accident_fee_service_id,
      v_from_car_number, v_old.id, true, v_group_id,
      concat_ws(' - ', 'تحويل من سيارة ' || COALESCE(v_from_car_number, 'غير محدد'),
                'عن طريق وسيط: ' || v_broker_name, NULLIF(v_old.notes, '')),
      v_uid
    )
    RETURNING id INTO v_new_id;

    -- trg_ledger_policy_created only records a positive company share
    IF v_charged AND v_company_due < 0 AND v_old.company_id IS NOT NULL THEN
      PERFORM insert_ledger_entry(
        'policy_created'::ledger_reference_type, v_new_id,
        'insurance_company'::ledger_counterparty_type, v_old.company_id,
        -v_company_due, 'company_payable_reversal'::ledger_category,
        'مرتجع من شركة التأمين - تحويل وثيقة',
        v_old.policy_type_parent::text, v_new_id, v_old.branch_id, v_uid, p_transfer_date);
    END IF;

    INSERT INTO public.policy_transfers (
      policy_id, new_policy_id, client_id, from_car_id, to_car_id, transfer_date, note,
      adjustment_type, adjustment_amount, fee_company, fee_profit, difference_customer, difference_company,
      created_by_admin_id, branch_id
    ) VALUES (
      v_old.id, v_new_id, v_old.client_id, v_old.car_id, p_to_car_id, p_transfer_date, NULLIF(p_note, ''),
      CASE WHEN v_charged THEN p_difference_type ELSE 'none' END,
      CASE WHEN v_charged AND p_difference_type <> 'none' THEN v_diff_customer END,
      CASE WHEN v_charged THEN COALESCE(p_fee_company, 0) ELSE 0 END,
      CASE WHEN v_charged THEN COALESCE(p_fee_profit, 0) ELSE 0 END,
      CASE WHEN v_charged THEN v_diff_customer ELSE 0 END,
      CASE WHEN v_charged THEN v_diff_company ELSE 0 END,
      v_uid, v_old.branch_id
    );

    -- Files follow the policy to its new file, as before
    UPDATE public.media_files
    SET entity_id = v_new_id
    WHERE entity_id = v_old.id
      AND entity_type IN ('policy', 'policy_insurance', 'policy_crm')
      AND deleted_at IS NULL;

    IF v_charged AND p_difference_type = 'refund' AND v_diff_customer > 0 THEN
      INSERT INTO public.customer_wallet_transactions (
        client_id, policy_id, transaction_type, amount, description, notes, created_by_admin_id, branch_id
      ) VALUES (
        v_old.client_id, v_new_id, 'transfer_refund_owed', v_diff_customer,
        'مرتجع تحويل وثيقة ' || COALESCE(v_old.policy_number, '') || ' - مستحق للعميل',
        NULLIF(p_difference_note, ''), v_uid, v_old.branch_id
      );
    END IF;

    IF v_charged AND COALESCE(p_collected, false) AND v_fee + v_price > 0 THEN
      INSERT INTO public.policy_payments (
        policy_id, payment_type, amount, payment_date, notes, created_by_admin_id, branch_id, source
      ) VALUES (
        v_new_id, 'cash', v_fee + v_price, p_transfer_date,
        concat_ws(' - ', 'رسوم تحويل الوثيقة من سيارة ' || COALESCE(v_from_car_number, ''), NULLIF(p_difference_note, '')),
        v_uid, v_old.branch_id, 'user'
      );
    END IF;

    old_policy_id := v_old.id;
    new_policy_id := v_new_id;
    RETURN NEXT;
  END LOOP;

  IF v_count <> array_length(p_policy_ids, 1) THEN
    RAISE EXCEPTION 'لم يتم العثور على كل الوثائق المطلوب تحويلها';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.transfer_policies(uuid[], uuid, uuid, date, numeric, numeric, text, numeric, numeric, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_policies(uuid[], uuid, uuid, date, numeric, numeric, text, numeric, numeric, boolean, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Debt: a transferred original that keeps its balance still counts, and a
-- transfer file opened for ELZAMI owes its fee (it has no compulsory premium).
-- Otherwise identical to drizzle/migrations/0003_debt_excludes_unpaid_elzami.sql
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_client_debt(p_client_id uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH broker_groups AS (
    SELECT DISTINCT group_id
    FROM policies
    WHERE client_id = p_client_id
      AND broker_id IS NOT NULL
      AND group_id IS NOT NULL
  ),
  active_policies AS (
    SELECT p.id,
           COALESCE(p.group_id, p.id) AS package_id,
           (p.policy_type_parent = 'ELZAMI' AND NOT p.transfer_fee_only) AS is_compulsory,
           COALESCE(p.insurance_price, 0) + COALESCE(p.office_commission, 0) AS price
    FROM policies p
    WHERE p.client_id = p_client_id
      AND COALESCE(p.cancelled, FALSE) = FALSE
      AND (COALESCE(p.transferred, FALSE) = FALSE OR p.transfer_keeps_balance)
      AND p.deleted_at IS NULL
      AND p.broker_id IS NULL
      AND (p.group_id IS NULL OR p.group_id NOT IN (SELECT group_id FROM broker_groups))
  ),
  pay AS (
    SELECT pp.policy_id, SUM(pp.amount) AS amt
    FROM policy_payments pp
    JOIN active_policies ap ON ap.id = pp.policy_id
    WHERE COALESCE(pp.refused, FALSE) = FALSE
    GROUP BY pp.policy_id
  ),
  packages AS (
    -- ELZAMI is never agency debt: only the non-ELZAMI price is owed.
    -- Money paid on the ELZAMI line up to its price covers ELZAMI only; any excess counts toward the package.
    SELECT
      SUM(CASE WHEN NOT ap.is_compulsory THEN ap.price ELSE 0 END)
      - (
          COALESCE(SUM(pay.amt), 0)
          - LEAST(
              COALESCE(SUM(CASE WHEN ap.is_compulsory THEN pay.amt ELSE 0 END), 0),
              SUM(CASE WHEN ap.is_compulsory THEN ap.price ELSE 0 END)
            )
        ) AS net
    FROM active_policies ap
    LEFT JOIN pay ON pay.policy_id = ap.id
    GROUP BY ap.package_id
  )
  SELECT COALESCE(SUM(GREATEST(0, net)), 0) FROM packages;
$function$;

CREATE OR REPLACE FUNCTION public.report_debt_policies_for_clients(p_client_ids uuid[])
 RETURNS TABLE(client_id uuid, policy_id uuid, policy_number text, insurance_price numeric, paid numeric, remaining numeric, end_date date, days_until_expiry integer, status text, policy_type_parent text, policy_type_child text, car_number text, group_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT is_active_user(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  RETURN QUERY
  WITH broker_groups AS (
    SELECT DISTINCT p.group_id
    FROM policies p
    WHERE p.client_id = ANY(p_client_ids)
      AND p.broker_id IS NOT NULL
      AND p.group_id IS NOT NULL
  ),
  active_policies AS (
    SELECT p.*,
           (p.policy_type_parent = 'ELZAMI' AND NOT p.transfer_fee_only) AS is_compulsory,
           COALESCE(p.insurance_price, 0) + COALESCE(p.office_commission, 0) AS price
    FROM policies p
    WHERE p.client_id = ANY(p_client_ids)
      AND p.cancelled = false
      AND (COALESCE(p.transferred, FALSE) = FALSE OR p.transfer_keeps_balance)
      AND p.deleted_at IS NULL
      AND p.broker_id IS NULL
      AND (p.group_id IS NULL OR p.group_id NOT IN (SELECT bg.group_id FROM broker_groups bg))
  ),
  policy_payments_agg AS (
    SELECT pp.policy_id, SUM(pp.amount) AS total_paid
    FROM policy_payments pp
    JOIN active_policies ap ON ap.id = pp.policy_id
    WHERE pp.refused IS NOT TRUE
    GROUP BY pp.policy_id
  ),
  group_totals AS (
    SELECT
      ap.group_id,
      COALESCE(SUM(CASE WHEN NOT ap.is_compulsory THEN ap.price ELSE 0 END), 0) AS non_elzami_price,
      GREATEST(0,
        COALESCE(SUM(CASE WHEN NOT ap.is_compulsory THEN ap.price ELSE 0 END), 0)
        - (
            COALESCE(SUM(ppa.total_paid), 0)
            - LEAST(
                COALESCE(SUM(CASE WHEN ap.is_compulsory THEN ppa.total_paid ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN ap.is_compulsory THEN ap.price ELSE 0 END), 0)
              )
          )
      ) AS group_remaining
    FROM active_policies ap
    LEFT JOIN policy_payments_agg ppa ON ppa.policy_id = ap.id
    WHERE ap.group_id IS NOT NULL
    GROUP BY ap.group_id
  )
  SELECT
    ap.client_id,
    ap.id AS policy_id,
    ap.policy_number,
    ap.price AS insurance_price,
    CASE
      WHEN gt.non_elzami_price > 0 AND NOT ap.is_compulsory THEN
        ROUND((ap.price / gt.non_elzami_price) * (gt.non_elzami_price - gt.group_remaining), 2)
      WHEN ap.is_compulsory THEN ap.price
      ELSE 0
    END AS paid,
    CASE
      WHEN gt.non_elzami_price > 0 AND NOT ap.is_compulsory THEN
        ROUND((ap.price / gt.non_elzami_price) * gt.group_remaining, 2)
      ELSE 0
    END AS remaining,
    ap.end_date,
    (ap.end_date - CURRENT_DATE)::integer AS days_until_expiry,
    CASE
      WHEN ap.cancelled = true THEN 'cancelled'
      WHEN ap.end_date < CURRENT_DATE THEN 'expired'
      ELSE 'active'
    END AS status,
    ap.policy_type_parent::text,
    ap.policy_type_child::text,
    car.car_number,
    ap.group_id
  FROM active_policies ap
  INNER JOIN group_totals gt ON gt.group_id = ap.group_id
  LEFT JOIN cars car ON car.id = ap.car_id
  WHERE gt.group_remaining > 0

  UNION ALL

  SELECT
    ap.client_id,
    ap.id AS policy_id,
    ap.policy_number,
    ap.price AS insurance_price,
    COALESCE(ppa.total_paid, 0) AS paid,
    GREATEST(0, ap.price - COALESCE(ppa.total_paid, 0)) AS remaining,
    ap.end_date,
    (ap.end_date - CURRENT_DATE)::integer AS days_until_expiry,
    CASE
      WHEN ap.cancelled = true THEN 'cancelled'
      WHEN ap.end_date < CURRENT_DATE THEN 'expired'
      ELSE 'active'
    END AS status,
    ap.policy_type_parent::text,
    ap.policy_type_child::text,
    car.car_number,
    ap.group_id
  FROM active_policies ap
  LEFT JOIN policy_payments_agg ppa ON ppa.policy_id = ap.id
  LEFT JOIN cars car ON car.id = ap.car_id
  WHERE ap.group_id IS NULL
    AND NOT ap.is_compulsory
    AND ap.price - COALESCE(ppa.total_paid, 0) > 0
  ORDER BY remaining DESC;
END;
$function$;

-- ---------------------------------------------------------------------------
-- Same transferred rule in the other reports. Patched in place so whatever else
-- their current version does is kept; the migration fails if the rule is not found.
-- ---------------------------------------------------------------------------
DO $patch$
DECLARE
  v_name text;
  v_oid oid;
  v_def text;
  v_new text;
  v_found boolean;
BEGIN
  FOREACH v_name IN ARRAY ARRAY['get_client_balance', 'report_client_debts', 'report_client_debts_summary', 'dashboard_company_production']
  LOOP
    v_found := false;
    -- Some of these exist in more than one signature
    FOR v_oid IN
      SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = v_name
    LOOP
      v_def := pg_get_functiondef(v_oid);
      IF v_def ILIKE '%transfer_keeps_balance%' THEN
        v_found := true;
        CONTINUE;
      END IF;

      v_new := regexp_replace(v_def, 'COALESCE\(p\.transferred,\s*false\)\s*=\s*false',
                              '(COALESCE(p.transferred, FALSE) = FALSE OR p.transfer_keeps_balance)', 'gi');
      v_new := regexp_replace(v_new, 'WHEN p\.transferred THEN 0',
                              'WHEN p.transferred AND NOT p.transfer_keeps_balance THEN 0', 'gi');
      IF v_new <> v_def THEN
        EXECUTE v_new;
        v_found := true;
      END IF;
    END LOOP;

    IF NOT v_found THEN
      RAISE EXCEPTION 'Function % has no transferred rule to update', v_name;
    END IF;
  END LOOP;
END;
$patch$;

NOTIFY pgrst, 'reload schema';
