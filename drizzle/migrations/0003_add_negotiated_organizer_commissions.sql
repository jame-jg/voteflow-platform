CREATE TABLE public.organizer_commissions (
  organizer_id uuid PRIMARY KEY,
  commission_rate numeric(5,2) NOT NULL,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organizer_commission_rate_range CHECK (commission_rate >= 0 AND commission_rate <= 100)
);

GRANT SELECT ON public.organizer_commissions TO authenticated;
GRANT ALL ON public.organizer_commissions TO service_role;
ALTER TABLE public.organizer_commissions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Organizers read own commission and admins read all"
ON public.organizer_commissions FOR SELECT TO authenticated
USING (organizer_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));

CREATE OR REPLACE FUNCTION public.get_commission_rate(p_organizer_id uuid)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT oc.commission_rate FROM public.organizer_commissions oc WHERE oc.organizer_id = p_organizer_id),
    (SELECT ps.commission_rate FROM public.platform_settings ps WHERE ps.id = 'default'),
    10.00
  );
$$;

REVOKE ALL ON FUNCTION public.get_commission_rate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_commission_rate(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_organizer_commission(p_organizer_id uuid, p_commission_rate numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin uuid := auth.uid();
BEGIN
  IF v_admin IS NULL OR NOT public.has_role(v_admin, 'admin') THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  IF p_commission_rate IS NULL OR p_commission_rate < 0 OR p_commission_rate > 100 THEN
    RAISE EXCEPTION 'Commission rate must be between 0 and 100';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = p_organizer_id AND ur.role IN ('organizer', 'admin')
  ) THEN
    RAISE EXCEPTION 'The selected account is not an organizer';
  END IF;

  INSERT INTO public.organizer_commissions (organizer_id, commission_rate, updated_by, updated_at)
  VALUES (p_organizer_id, p_commission_rate, v_admin, now())
  ON CONFLICT (organizer_id) DO UPDATE
  SET commission_rate = EXCLUDED.commission_rate, updated_by = EXCLUDED.updated_by, updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.set_organizer_commission(uuid,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_organizer_commission(uuid,numeric) TO authenticated, service_role;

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

  SELECT public.get_commission_rate(v_user) INTO v_rate;

  RETURN QUERY SELECT v_gross, v_commission, v_gross - v_commission, v_pending, v_paid,
    v_gross - v_commission - v_pending - v_paid, v_rate;
END;
$$;

DROP POLICY "Admins update platform settings" ON public.platform_settings;
CREATE POLICY "Admins update platform settings"
ON public.platform_settings FOR UPDATE TO authenticated
USING ((select public.has_role((select auth.uid()), 'admin')))
WITH CHECK ((select public.has_role((select auth.uid()), 'admin')));

DROP POLICY "Organizers view own withdrawals and admins view all" ON public.withdrawal_requests;
CREATE POLICY "Organizers view own withdrawals and admins view all"
ON public.withdrawal_requests FOR SELECT TO authenticated
USING (organizer_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));