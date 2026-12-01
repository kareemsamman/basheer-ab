CREATE OR REPLACE FUNCTION public.create_receipt_for_payment(p policy_payments)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_client_name text;
  v_car_number text;
  v_car_id uuid;
  v_client_id uuid;
  v_parent text;
BEGIN
  -- Refused / failed: no money received
  IF COALESCE(p.refused, false) THEN RETURN; END IF;
  -- ELZAMI placeholder recorded by the wizard: the office never receives it
  IF COALESCE(p.locked, false) OR p.source = 'system' THEN RETURN; END IF;
  -- Nothing received (₪0) or money paid back
  IF COALESCE(p.amount, 0) <= 0 THEN RETURN; END IF;
  -- A card charged through Tranzila gets an AB receipt like any other payment

  SELECT pol.client_id, pol.car_id, pol.policy_type_parent
  INTO v_client_id, v_car_id, v_parent
  FROM policies pol WHERE pol.id = p.policy_id;

  IF v_parent = 'ELZAMI' THEN RETURN; END IF;

  SELECT full_name INTO v_client_name FROM clients WHERE id = v_client_id;
  IF v_car_id IS NOT NULL THEN
    SELECT car_number INTO v_car_number FROM cars WHERE id = v_car_id;
  END IF;

  INSERT INTO receipts (
    receipt_type, source, client_name, client_id, car_number, car_id,
    amount, receipt_date, payment_id, policy_id, notes,
    payment_method, cheque_number, cheque_date, card_last_four
  ) VALUES (
    CASE WHEN p.payment_type::text = 'accident_fee' THEN 'accident_fee' ELSE 'payment' END,
    'auto', COALESCE(v_client_name, 'לקוח'), v_client_id, v_car_number, v_car_id,
    p.amount, COALESCE(p.payment_date, (now() AT TIME ZONE 'Asia/Jerusalem')::date),
    p.id, p.policy_id, p.notes,
    p.payment_type::text, p.cheque_number, p.cheque_date, p.card_last_four
  )
  ON CONFLICT (payment_id) DO NOTHING;
END;
$function$;

-- Issue the receipt of one payment on demand (a payment recorded while card
-- payments got none). Same rules as the automatic path; never a second receipt.
CREATE OR REPLACE FUNCTION public.issue_receipt_for_payment(p_payment_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_payment policy_payments;
BEGIN
  SELECT * INTO v_payment FROM policy_payments WHERE id = p_payment_id;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM create_receipt_for_payment(v_payment);
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.issue_receipt_for_payment(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_receipt_for_payment(uuid) TO service_role;