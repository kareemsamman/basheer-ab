-- Move a payment to another policy of the same client.
--
-- A customer sometimes pays in advance on one policy (e.g. an extra 200 charged
-- by card together with the ELZAMI) toward a policy issued later (e.g. THIRD).
-- Recording the later policy as fully paid in cash then shows cash that never
-- came in and counts the advance twice. Moving the original payment keeps its
-- date, method and receipt, and only changes which policy it pays.
--
-- p_reduce_source_commission: the advance had been entered as office
-- commission on the source policy; lower that commission by the moved amount
-- so it is not counted as income twice.

CREATE OR REPLACE FUNCTION public.move_payment_to_policy(
  p_payment_id uuid,
  p_target_policy_id uuid,
  p_reduce_source_commission boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_payment public.policy_payments%ROWTYPE;
  v_source public.policies%ROWTYPE;
  v_target public.policies%ROWTYPE;
  v_car_number text;
BEGIN
  IF NOT is_active_user(auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT * INTO v_payment FROM public.policy_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'الدفعة غير موجودة';
  END IF;

  IF COALESCE(v_payment.locked, false) OR v_payment.source = 'system' THEN
    RAISE EXCEPTION 'لا يمكن نقل دفعة تلقائية (إلزامي)';
  END IF;

  IF COALESCE(v_payment.refused, false) THEN
    RAISE EXCEPTION 'لا يمكن نقل دفعة راجعة';
  END IF;

  IF v_payment.policy_id = p_target_policy_id THEN
    RAISE EXCEPTION 'الدفعة مسجلة على هذه الوثيقة أصلاً';
  END IF;

  SELECT * INTO v_source FROM public.policies WHERE id = v_payment.policy_id FOR UPDATE;
  SELECT * INTO v_target FROM public.policies WHERE id = p_target_policy_id;

  IF v_target.id IS NULL OR v_target.deleted_at IS NOT NULL
     OR COALESCE(v_target.cancelled, false) OR COALESCE(v_target.transferred, false) THEN
    RAISE EXCEPTION 'الوثيقة المختارة غير فعالة';
  END IF;

  IF v_target.client_id IS DISTINCT FROM v_source.client_id THEN
    RAISE EXCEPTION 'يمكن نقل الدفعة فقط لوثيقة لنفس العميل';
  END IF;

  IF NOT can_access_branch(auth.uid(), v_source.branch_id)
     OR NOT can_access_branch(auth.uid(), v_target.branch_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  -- trg_validate_policy_payment_total rejects the move if the target would be overpaid
  UPDATE public.policy_payments
  SET policy_id = p_target_policy_id,
      notes = concat_ws(' | ', NULLIF(notes, ''),
                        'منقولة من وثيقة ' || COALESCE(v_source.policy_number, v_source.policy_type_parent::text))
  WHERE id = p_payment_id;

  IF p_reduce_source_commission THEN
    UPDATE public.policies
    SET office_commission = GREATEST(0, COALESCE(office_commission, 0) - v_payment.amount)
    WHERE id = v_source.id;
  END IF;

  SELECT car_number INTO v_car_number FROM public.cars WHERE id = v_target.car_id;

  UPDATE public.receipts
  SET policy_id = v_target.id,
      car_id = v_target.car_id,
      car_number = COALESCE(v_car_number, car_number)
  WHERE payment_id = p_payment_id;

  UPDATE public.ab_ledger
  SET policy_id = v_target.id,
      policy_type = v_target.policy_type_parent::text
  WHERE reference_type = 'payment_received'
    AND reference_id = p_payment_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.move_payment_to_policy(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_payment_to_policy(uuid, uuid, boolean) TO authenticated, service_role;
