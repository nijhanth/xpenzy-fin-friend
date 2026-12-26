-- Lend & Borrow: money given to / taken from a person. This is NOT
-- expense/income/budget money. Account balances are derived in the app:
-- lend deducts, borrow credits, received credits, paid back deducts.
-- Outstanding receivable/payable joins net worth.

CREATE TABLE IF NOT EXISTS public.lend_borrow_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('lend','borrow')),
  person_name TEXT NOT NULL CHECK (btrim(person_name) <> ''),
  principal NUMERIC(14,2) NOT NULL CHECK (principal > 0),
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE,
  note TEXT,
  reminder_enabled BOOLEAN NOT NULL DEFAULT true,
  reminder_id UUID REFERENCES public.notes(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.lend_borrow_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entry_id UUID NOT NULL REFERENCES public.lend_borrow_entries(id) ON DELETE CASCADE,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  account_id UUID NOT NULL REFERENCES public.financial_accounts(id) ON DELETE RESTRICT,
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  note TEXT,
  operation_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lend_borrow_entries_user_due_idx ON public.lend_borrow_entries(user_id,due_date,entry_date);
CREATE INDEX IF NOT EXISTS lend_borrow_payments_entry_idx ON public.lend_borrow_payments(entry_id,payment_date);
CREATE UNIQUE INDEX IF NOT EXISTS lend_borrow_payments_operation_uidx
  ON public.lend_borrow_payments(user_id,operation_id) WHERE operation_id IS NOT NULL;
ALTER TABLE public.lend_borrow_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lend_borrow_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own lend borrow entries" ON public.lend_borrow_entries;
CREATE POLICY "Users manage own lend borrow entries" ON public.lend_borrow_entries
  FOR ALL USING (auth.uid()=user_id) WITH CHECK (auth.uid()=user_id);
DROP POLICY IF EXISTS "Users manage own lend borrow payments" ON public.lend_borrow_payments;
CREATE POLICY "Users manage own lend borrow payments" ON public.lend_borrow_payments
  FOR ALL USING (auth.uid()=user_id) WITH CHECK (auth.uid()=user_id);
GRANT SELECT,INSERT,UPDATE,DELETE ON public.lend_borrow_entries,public.lend_borrow_payments TO authenticated;

-- Extend shared idempotency ledger.
DO $$ DECLARE c TEXT; BEGIN
  SELECT conname INTO c FROM pg_constraint
   WHERE conrelid='public.operation_idempotency'::regclass AND contype='c'
     AND pg_get_constraintdef(oid) LIKE '%operation_type%';
  IF c IS NOT NULL THEN EXECUTE format('ALTER TABLE public.operation_idempotency DROP CONSTRAINT %I',c); END IF;
END $$;
ALTER TABLE public.operation_idempotency ADD CONSTRAINT operation_idempotency_operation_type_check
 CHECK (operation_type IN ('withdraw_from_savings_goal','withdraw_from_investment','record_investment_asset_event',
 'add_savings_money','assign_existing_savings','save_lend_borrow','record_lend_borrow_payment','delete_lend_borrow','delete_lend_borrow_payment'));

CREATE OR REPLACE FUNCTION public.sync_lend_borrow_reminder(p_entry_id UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE e public.lend_borrow_entries%ROWTYPE; v_paid NUMERIC; v_out NUMERIC; v_id UUID;
BEGIN
  SELECT * INTO e FROM public.lend_borrow_entries WHERE id=p_entry_id AND user_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT coalesce(sum(amount),0) INTO v_paid FROM public.lend_borrow_payments WHERE entry_id=e.id;
  v_out := greatest(e.principal-v_paid,0);
  IF NOT e.reminder_enabled OR e.due_date IS NULL OR v_out<=0 THEN
    IF e.reminder_id IS NOT NULL THEN
      UPDATE public.notes SET is_completed=true,updated_at=now() WHERE id=e.reminder_id AND user_id=e.user_id;
    END IF;
    RETURN e.reminder_id;
  END IF;
  IF e.reminder_id IS NOT NULL THEN
    UPDATE public.notes SET title=CASE WHEN e.direction='lend' THEN 'Receive from ' ELSE 'Pay back ' END||e.person_name,
      amount=v_out,due_date=e.due_date,category='Lend & Borrow',priority='medium',is_completed=false,
      reminder='1 day before',notes=coalesce(e.note,''),repeat_monthly=false,repeat_anchor_day=NULL,updated_at=now()
     WHERE id=e.reminder_id AND user_id=e.user_id RETURNING id INTO v_id;
  END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.notes(user_id,title,amount,due_date,category,priority,is_completed,reminder,notes,repeat_monthly,repeat_anchor_day)
    VALUES(e.user_id,CASE WHEN e.direction='lend' THEN 'Receive from ' ELSE 'Pay back ' END||e.person_name,
      v_out,e.due_date,'Lend & Borrow','medium',false,'1 day before',coalesce(e.note,''),false,NULL)
    RETURNING id INTO v_id;
    UPDATE public.lend_borrow_entries SET reminder_id=v_id WHERE id=e.id;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.save_lend_borrow(
 p_operation_id UUID,p_entry_id UUID,p_direction TEXT,p_person_name TEXT,p_principal NUMERIC,
 p_account_id UUID,p_entry_date DATE,p_due_date DATE,p_note TEXT,p_reminder_enabled BOOLEAN)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_user UUID:=auth.uid(); v_existing JSONB; v_id UUID; v_paid NUMERIC; v_old_direction TEXT;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication is required.'; END IF;
  IF p_operation_id IS NULL THEN RAISE EXCEPTION 'Operation id is required.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text||':'||p_operation_id::text,0));
  SELECT result INTO v_existing FROM public.operation_idempotency
   WHERE user_id=v_user AND operation_id=p_operation_id AND operation_type='save_lend_borrow';
  IF FOUND THEN RETURN (v_existing#>>'{}')::uuid; END IF;
  IF p_direction NOT IN ('lend','borrow') OR btrim(coalesce(p_person_name,''))=''
     OR p_principal IS NULL OR p_principal<=0 OR p_entry_date IS NULL THEN
    RAISE EXCEPTION 'Enter person, amount and date.';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=p_account_id AND user_id=v_user) THEN
    RAISE EXCEPTION 'Select your account.';
  END IF;
  IF p_entry_id IS NULL THEN
    INSERT INTO public.lend_borrow_entries(user_id,direction,person_name,principal,account_id,entry_date,due_date,note,reminder_enabled)
    VALUES(v_user,p_direction,btrim(p_person_name),round(p_principal,2),p_account_id,p_entry_date,p_due_date,nullif(btrim(coalesce(p_note,'')),''),coalesce(p_reminder_enabled,true))
    RETURNING id INTO v_id;
  ELSE
    SELECT direction INTO v_old_direction FROM public.lend_borrow_entries WHERE id=p_entry_id AND user_id=v_user FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Lend / Borrow entry not found.'; END IF;
    IF v_old_direction<>p_direction THEN RAISE EXCEPTION 'Lend / Borrow type cannot be changed. Delete and add again.'; END IF;
    SELECT coalesce(sum(amount),0) INTO v_paid FROM public.lend_borrow_payments WHERE entry_id=p_entry_id;
    IF round(p_principal,2)<v_paid THEN RAISE EXCEPTION 'Amount cannot be less than already settled.'; END IF;
    UPDATE public.lend_borrow_entries SET person_name=btrim(p_person_name),principal=round(p_principal,2),
      account_id=p_account_id,entry_date=p_entry_date,due_date=p_due_date,
      note=nullif(btrim(coalesce(p_note,'')),''),reminder_enabled=coalesce(p_reminder_enabled,true),updated_at=now()
     WHERE id=p_entry_id RETURNING id INTO v_id;
  END IF;
  PERFORM public.sync_lend_borrow_reminder(v_id);
  INSERT INTO public.operation_idempotency(user_id,operation_id,operation_type,result)
  VALUES(v_user,p_operation_id,'save_lend_borrow',to_jsonb(v_id));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.record_lend_borrow_payment(
 p_operation_id UUID,p_entry_id UUID,p_amount NUMERIC,p_account_id UUID,p_payment_date DATE,p_note TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_user UUID:=auth.uid(); v_existing JSONB; e public.lend_borrow_entries%ROWTYPE; v_paid NUMERIC; v_id UUID;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication is required.'; END IF;
  IF p_operation_id IS NULL THEN RAISE EXCEPTION 'Operation id is required.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text||':'||p_operation_id::text,0));
  SELECT result INTO v_existing FROM public.operation_idempotency
   WHERE user_id=v_user AND operation_id=p_operation_id AND operation_type='record_lend_borrow_payment';
  IF FOUND THEN RETURN (v_existing#>>'{}')::uuid; END IF;
  SELECT * INTO e FROM public.lend_borrow_entries WHERE id=p_entry_id AND user_id=v_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lend / Borrow entry not found.'; END IF;
  IF p_amount IS NULL OR p_amount<=0 OR p_payment_date IS NULL THEN RAISE EXCEPTION 'Enter amount and date.'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.financial_accounts WHERE id=p_account_id AND user_id=v_user) THEN RAISE EXCEPTION 'Select your account.'; END IF;
  SELECT coalesce(sum(amount),0) INTO v_paid FROM public.lend_borrow_payments WHERE entry_id=e.id;
  IF round(p_amount,2)>e.principal-v_paid THEN RAISE EXCEPTION 'Amount is more than balance pending.'; END IF;
  INSERT INTO public.lend_borrow_payments(user_id,entry_id,amount,account_id,payment_date,note,operation_id)
  VALUES(v_user,e.id,round(p_amount,2),p_account_id,p_payment_date,nullif(btrim(coalesce(p_note,'')),''),p_operation_id)
  RETURNING id INTO v_id;
  PERFORM public.sync_lend_borrow_reminder(e.id);
  INSERT INTO public.operation_idempotency(user_id,operation_id,operation_type,result)
  VALUES(v_user,p_operation_id,'record_lend_borrow_payment',to_jsonb(v_id));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.delete_lend_borrow(p_operation_id UUID,p_entry_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_user UUID:=auth.uid(); v_reminder UUID;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication is required.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text||':'||p_operation_id::text,0));
  IF EXISTS(SELECT 1 FROM public.operation_idempotency WHERE user_id=v_user AND operation_id=p_operation_id AND operation_type='delete_lend_borrow') THEN RETURN true; END IF;
  SELECT reminder_id INTO v_reminder FROM public.lend_borrow_entries WHERE id=p_entry_id AND user_id=v_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lend / Borrow entry not found.'; END IF;
  DELETE FROM public.lend_borrow_entries WHERE id=p_entry_id;
  IF v_reminder IS NOT NULL THEN DELETE FROM public.notes WHERE id=v_reminder AND user_id=v_user; END IF;
  INSERT INTO public.operation_idempotency(user_id,operation_id,operation_type,result) VALUES(v_user,p_operation_id,'delete_lend_borrow','true'::jsonb);
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.delete_lend_borrow_payment(p_operation_id UUID,p_payment_id UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE v_user UUID:=auth.uid(); v_entry UUID;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication is required.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user::text||':'||p_operation_id::text,0));
  IF EXISTS(SELECT 1 FROM public.operation_idempotency WHERE user_id=v_user AND operation_id=p_operation_id AND operation_type='delete_lend_borrow_payment') THEN RETURN true; END IF;
  SELECT entry_id INTO v_entry FROM public.lend_borrow_payments WHERE id=p_payment_id AND user_id=v_user;
  IF NOT FOUND THEN RAISE EXCEPTION 'History entry not found.'; END IF;
  DELETE FROM public.lend_borrow_payments WHERE id=p_payment_id;
  PERFORM public.sync_lend_borrow_reminder(v_entry);
  INSERT INTO public.operation_idempotency(user_id,operation_id,operation_type,result) VALUES(v_user,p_operation_id,'delete_lend_borrow_payment','true'::jsonb);
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.sync_lend_borrow_reminder(UUID) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_lend_borrow(UUID,UUID,TEXT,TEXT,NUMERIC,UUID,DATE,DATE,TEXT,BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_lend_borrow_payment(UUID,UUID,NUMERIC,UUID,DATE,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_lend_borrow(UUID,UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_lend_borrow_payment(UUID,UUID) TO authenticated;
NOTIFY pgrst,'reload schema';
