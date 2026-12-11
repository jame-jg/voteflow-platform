CREATE TABLE public.platform_settings (
  id text PRIMARY KEY DEFAULT 'default',
  commission_rate numeric(5,2) NOT NULL DEFAULT 10.00,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_settings_singleton CHECK (id = 'default'),
  CONSTRAINT platform_settings_commission_range CHECK (commission_rate >= 0 AND commission_rate <= 100)
);

GRANT SELECT, UPDATE ON public.platform_settings TO authenticated;
GRANT ALL ON public.platform_settings TO service_role;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Signed-in users read platform settings"
ON public.platform_settings FOR SELECT TO authenticated
USING (id = 'default');

CREATE POLICY "Admins update platform settings"
ON public.platform_settings FOR UPDATE TO authenticated
USING (public.has_role(auth.uid(), 'admin'))
WITH CHECK (public.has_role(auth.uid(), 'admin'));

INSERT INTO public.platform_settings (id, commission_rate)
VALUES ('default', 10.00);

ALTER TABLE public.payments ADD COLUMN commission_rate numeric(5,2) NOT NULL DEFAULT 10.00;
ALTER TABLE public.payments ADD COLUMN commission_amount integer NOT NULL DEFAULT 0;
ALTER TABLE public.payments ADD COLUMN organizer_amount integer NOT NULL DEFAULT 0;

UPDATE public.payments
SET commission_amount = round(amount * commission_rate / 100)::integer,
    organizer_amount = amount - round(amount * commission_rate / 100)::integer;

ALTER TABLE public.payments ADD CONSTRAINT payments_commission_rate_range CHECK (commission_rate >= 0 AND commission_rate <= 100);
ALTER TABLE public.payments ADD CONSTRAINT payments_commission_amount_nonnegative CHECK (commission_amount >= 0);
ALTER TABLE public.payments ADD CONSTRAINT payments_organizer_amount_nonnegative CHECK (organizer_amount >= 0);

CREATE TABLE public.withdrawal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id uuid NOT NULL,
  amount integer NOT NULL,
  currency text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  payout_method text NOT NULL,
  account_name text NOT NULL,
  account_number text NOT NULL,
  provider text NOT NULL,
  payout_reference text,
  admin_note text,
  reviewed_by uuid,
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  paid_at timestamptz,
  CONSTRAINT withdrawal_amount_positive CHECK (amount > 0),
  CONSTRAINT withdrawal_status_valid CHECK (status IN ('pending', 'approved', 'rejected', 'paid')),
  CONSTRAINT withdrawal_method_valid CHECK (payout_method IN ('mobile_money', 'bank_transfer')),
  CONSTRAINT withdrawal_currency_valid CHECK (currency IN ('NGN', 'GHS', 'USD', 'KES', 'ZAR', 'GBP', 'EUR'))
);

GRANT SELECT ON public.withdrawal_requests TO authenticated;
GRANT ALL ON public.withdrawal_requests TO service_role;
ALTER TABLE public.withdrawal_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Organizers view own withdrawals and admins view all"
ON public.withdrawal_requests FOR SELECT TO authenticated
USING (organizer_id = auth.uid() OR public.has_role(auth.uid(), 'admin'));

CREATE INDEX withdrawal_requests_organizer_currency_idx ON public.withdrawal_requests (organizer_id, currency, status);
CREATE INDEX payments_event_status_currency_idx ON public.payments (event_id, status);

CREATE OR REPLACE FUNCTION public.get_organizer_finance(p_currency text)
RETURNS TABLE (
  gross_amount bigint,
  commission_amount bigint,
  net_amount bigint,
  pending_amount bigint,
  paid_amount bigint,
  available_amount bigint,
  commission_rate numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_gross bigint := 0;
  v_commission bigint := 0;
  v_pending bigint := 0;
  v_paid bigint := 0;
  v_rate numeric := 10.00;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (public.has_role(v_user, 'organizer') OR public.has_role(v_user, 'admin')) THEN
    RAISE EXCEPTION 'Organizer access required';
  END IF;

  SELECT COALESCE(sum(p.amount), 0), COALESCE(sum(p.commission_amount), 0)
  INTO v_gross, v_commission
  FROM public.payments p
  JOIN public.events e ON e.id = p.event_id
  WHERE e.organizer_id = v_user AND e.currency = p_currency AND p.status = 'success';

  SELECT
    COALESCE(sum(w.amount) FILTER (WHERE w.status IN ('pending', 'approved')), 0),
    COALESCE(sum(w.amount) FILTER (WHERE w.status = 'paid'), 0)
  INTO v_pending, v_paid
  FROM public.withdrawal_requests w
  WHERE w.organizer_id = v_user AND w.currency = p_currency;

  SELECT s.commission_rate INTO v_rate FROM public.platform_settings s WHERE s.id = 'default';

  RETURN QUERY SELECT v_gross, v_commission, v_gross - v_commission, v_pending, v_paid,
    v_gross - v_commission - v_pending - v_paid, v_rate;
END;
$$;

REVOKE ALL ON FUNCTION public.get_organizer_finance(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_organizer_finance(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.request_withdrawal(
  p_amount integer,
  p_currency text,
  p_payout_method text,
  p_account_name text,
  p_account_number text,
  p_provider text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_available bigint;
  v_id uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (public.has_role(v_user, 'organizer') OR public.has_role(v_user, 'admin')) THEN
    RAISE EXCEPTION 'Organizer access required';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN RAISE EXCEPTION 'Enter an amount greater than zero'; END IF;
  IF p_currency NOT IN ('NGN', 'GHS', 'USD', 'KES', 'ZAR', 'GBP', 'EUR') THEN RAISE EXCEPTION 'Unsupported currency'; END IF;
  IF p_payout_method NOT IN ('mobile_money', 'bank_transfer') THEN RAISE EXCEPTION 'Unsupported payout method'; END IF;
  IF length(trim(p_account_name)) < 2 OR length(trim(p_account_number)) < 5 OR length(trim(p_provider)) < 2 THEN
    RAISE EXCEPTION 'Complete all payout account details';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(v_user::text || ':' || p_currency));

  SELECT f.available_amount INTO v_available FROM public.get_organizer_finance(p_currency) f;
  IF p_amount > v_available THEN
    RAISE EXCEPTION 'Requested amount exceeds your available balance of % %', p_currency, v_available;
  END IF;

  INSERT INTO public.withdrawal_requests (
    organizer_id, amount, currency, payout_method, account_name, account_number, provider
  ) VALUES (
    v_user, p_amount, p_currency, p_payout_method, trim(p_account_name), trim(p_account_number), trim(p_provider)
  ) RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.request_withdrawal(integer,text,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_withdrawal(integer,text,text,text,text,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.review_withdrawal(
  p_request_id uuid,
  p_action text,
  p_note text DEFAULT NULL,
  p_reference text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
  v_status text;
BEGIN
  IF v_admin IS NULL OR NOT public.has_role(v_admin, 'admin') THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  IF p_action NOT IN ('approved', 'rejected', 'paid') THEN RAISE EXCEPTION 'Invalid review action'; END IF;

  SELECT status INTO v_status FROM public.withdrawal_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Withdrawal request not found'; END IF;

  IF p_action = 'approved' AND v_status <> 'pending' THEN RAISE EXCEPTION 'Only pending requests can be approved'; END IF;
  IF p_action = 'rejected' AND v_status NOT IN ('pending', 'approved') THEN RAISE EXCEPTION 'This request can no longer be rejected'; END IF;
  IF p_action = 'paid' AND v_status <> 'approved' THEN RAISE EXCEPTION 'Approve the request before marking it paid'; END IF;
  IF p_action = 'paid' AND length(trim(COALESCE(p_reference, ''))) < 3 THEN
    RAISE EXCEPTION 'A payout reference is required when marking a request paid';
  END IF;

  UPDATE public.withdrawal_requests
  SET status = p_action,
      admin_note = NULLIF(trim(COALESCE(p_note, '')), ''),
      payout_reference = CASE WHEN p_action = 'paid' THEN trim(p_reference) ELSE payout_reference END,
      reviewed_by = v_admin,
      reviewed_at = now(),
      paid_at = CASE WHEN p_action = 'paid' THEN now() ELSE paid_at END
  WHERE id = p_request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.review_withdrawal(uuid,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_withdrawal(uuid,text,text,text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.confirm_payment(p_reference text, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment record;
  v_commission integer;
  i integer;
BEGIN
  IF p_status NOT IN ('success', 'failed') THEN RAISE EXCEPTION 'Invalid payment status'; END IF;

  SELECT * INTO v_payment FROM public.payments WHERE paystack_reference = p_reference FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found'; END IF;
  IF v_payment.status = 'success' THEN RETURN; END IF;

  IF p_status = 'success' THEN
    v_commission := round(v_payment.amount * v_payment.commission_rate / 100)::integer;
    UPDATE public.payments
    SET status = 'success', commission_amount = v_commission,
        organizer_amount = v_payment.amount - v_commission
    WHERE id = v_payment.id;

    FOR i IN 1..v_payment.vote_count LOOP
      INSERT INTO public.votes (user_id, event_id, contestant_id, payment_id)
      VALUES (v_payment.user_id, v_payment.event_id, v_payment.contestant_id, v_payment.id);
    END LOOP;

    UPDATE public.contestants
    SET vote_count = vote_count + v_payment.vote_count
    WHERE id = v_payment.contestant_id;
  ELSE
    UPDATE public.payments
    SET status = 'failed', commission_amount = 0, organizer_amount = 0
    WHERE id = v_payment.id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_payment(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_payment(text,text) TO service_role;