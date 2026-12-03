ALTER TABLE public.expense_entries ADD COLUMN IF NOT EXISTS goal_id uuid REFERENCES public.savings_goals(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_expense_entries_goal_id ON public.expense_entries(goal_id);
ALTER TABLE public.budget_categories
  ADD COLUMN IF NOT EXISTS current numeric DEFAULT 0,
  ADD COLUMN IF NOT EXISTS icon text DEFAULT '💰',
  ADD COLUMN IF NOT EXISTS start_date date,
  ADD COLUMN IF NOT EXISTS end_date date,
  ADD COLUMN IF NOT EXISTS year integer,
  ADD COLUMN IF NOT EXISTS month integer,
  ADD COLUMN IF NOT EXISTS week integer,
  ADD COLUMN IF NOT EXISTS linked_type text DEFAULT 'expenses',
  ADD COLUMN IF NOT EXISTS linked_id uuid;
CREATE INDEX IF NOT EXISTS idx_budget_categories_linked ON public.budget_categories(linked_type, linked_id);

CREATE TABLE IF NOT EXISTS public.ai_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_user_created ON public.ai_chat_messages(user_id, created_at DESC);
ALTER TABLE public.ai_chat_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can manage their own AI chat messages" ON public.ai_chat_messages FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
GRANT SELECT, INSERT, DELETE ON public.ai_chat_messages TO authenticated;

CREATE TABLE IF NOT EXISTS public.ai_user_memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  memory text NOT NULL CHECK (char_length(memory) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, memory)
);
CREATE INDEX IF NOT EXISTS idx_ai_user_memories_user_created ON public.ai_user_memories(user_id, created_at DESC);
ALTER TABLE public.ai_user_memories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can manage their own AI memories" ON public.ai_user_memories FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
GRANT SELECT, INSERT, DELETE ON public.ai_user_memories TO authenticated;

ALTER TABLE public.user_preferences ADD COLUMN IF NOT EXISTS ai_memory_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.investment_entries ADD COLUMN IF NOT EXISTS initial_invested numeric;
UPDATE public.investment_entries SET initial_invested = invested WHERE initial_invested IS NULL;
ALTER TABLE public.investment_entries ALTER COLUMN initial_invested SET NOT NULL;

CREATE OR REPLACE FUNCTION public.update_investment_total()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  base_invested numeric; total_transaction_amount numeric; total_profit_loss numeric; investment_row_id uuid;
BEGIN
  investment_row_id := COALESCE(NEW.investment_id, OLD.investment_id);
  SELECT initial_invested INTO base_invested FROM public.investment_entries WHERE id = investment_row_id;
  SELECT COALESCE(SUM(amount), 0), COALESCE(SUM(profit_loss), 0) INTO total_transaction_amount, total_profit_loss
  FROM public.investment_transactions WHERE investment_id = investment_row_id;
  UPDATE public.investment_entries
  SET invested = base_invested + total_transaction_amount,
      current = base_invested + total_transaction_amount + total_profit_loss
  WHERE id = investment_row_id;
  RETURN COALESCE(NEW, OLD);
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_budget_from_investments()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  UPDATE public.budget_categories
  SET current = (
    SELECT COALESCE(SUM(it.amount), 0)
    FROM public.investment_transactions it
    WHERE it.investment_id = COALESCE(NEW.investment_id, OLD.investment_id)
      AND it.amount > 0
      AND COALESCE(it.notes, '') NOT LIKE 'Statement snapshot:%'
      AND (
        (budget_categories.period = 'monthly' AND EXTRACT(YEAR FROM it.date) = budget_categories.year AND (EXTRACT(MONTH FROM it.date) - 1) = budget_categories.month)
        OR (budget_categories.period = 'yearly' AND EXTRACT(YEAR FROM it.date) = budget_categories.year)
        OR (budget_categories.period = 'weekly' AND EXTRACT(YEAR FROM it.date) = budget_categories.year AND (EXTRACT(MONTH FROM it.date) - 1) = budget_categories.month AND CEIL(EXTRACT(DAY FROM it.date) / 7.0) = budget_categories.week)
      )
  )
  WHERE linked_type = 'investment' AND linked_id = COALESCE(NEW.investment_id, OLD.investment_id);
  RETURN COALESCE(NEW, OLD);
END;
$function$;

ALTER TABLE public.savings_goals
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS completed_date timestamptz;

ALTER TABLE public.expense_entries ADD COLUMN IF NOT EXISTS linked_note_id UUID REFERENCES public.notes(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS expense_entries_linked_note_id_idx ON public.expense_entries (linked_note_id) WHERE linked_note_id IS NOT NULL;
ALTER TABLE public.savings_transactions ADD COLUMN IF NOT EXISTS linked_note_id UUID REFERENCES public.notes(id) ON DELETE SET NULL;
ALTER TABLE public.investment_transactions ADD COLUMN IF NOT EXISTS linked_note_id UUID REFERENCES public.notes(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS savings_transactions_linked_note_id_key ON public.savings_transactions (linked_note_id) WHERE linked_note_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS investment_transactions_linked_note_id_key ON public.investment_transactions (linked_note_id) WHERE linked_note_id IS NOT NULL;
ALTER TABLE public.investment_entries ADD COLUMN IF NOT EXISTS linked_note_id UUID REFERENCES public.notes(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS investment_entries_linked_note_id_key ON public.investment_entries (linked_note_id) WHERE linked_note_id IS NOT NULL;

CREATE TABLE public.financial_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  bank_name TEXT NOT NULL CHECK (char_length(bank_name) BETWEEN 1 AND 80),
  account_type TEXT NOT NULL CHECK (account_type IN ('savings', 'current', 'salary', 'cash', 'wallet', 'other')),
  branch_name TEXT,
  ifsc_code TEXT CHECK (ifsc_code IS NULL OR ifsc_code ~ '^[A-Za-z]{4}0[A-Za-z0-9]{6}$'),
  last_four TEXT CHECK (last_four IS NULL OR last_four ~ '^[0-9]{4}$'),
  opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
  opening_balance_date DATE NOT NULL DEFAULT CURRENT_DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, user_id)
);
ALTER TABLE public.financial_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can manage their own financial accounts" ON public.financial_accounts FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE TRIGGER update_financial_accounts_updated_at BEFORE UPDATE ON public.financial_accounts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.income_entries ADD COLUMN account_id UUID;
ALTER TABLE public.income_entries ADD CONSTRAINT income_entries_account_owner_fkey
  FOREIGN KEY (account_id, user_id) REFERENCES public.financial_accounts(id, user_id) ON DELETE SET NULL (account_id);
ALTER TABLE public.expense_entries ADD COLUMN account_id UUID;
ALTER TABLE public.expense_entries ADD CONSTRAINT expense_entries_account_owner_fkey
  FOREIGN KEY (account_id, user_id) REFERENCES public.financial_accounts(id, user_id) ON DELETE SET NULL (account_id);
ALTER TABLE public.savings_transactions ADD COLUMN account_id UUID;
ALTER TABLE public.savings_transactions ADD CONSTRAINT savings_transactions_account_owner_fkey
  FOREIGN KEY (account_id, user_id) REFERENCES public.financial_accounts(id, user_id) ON DELETE SET NULL (account_id);
ALTER TABLE public.investment_transactions ADD COLUMN account_id UUID;
ALTER TABLE public.investment_transactions ADD CONSTRAINT investment_transactions_account_owner_fkey
  FOREIGN KEY (account_id, user_id) REFERENCES public.financial_accounts(id, user_id) ON DELETE SET NULL (account_id);
CREATE UNIQUE INDEX IF NOT EXISTS savings_goals_id_user_id_key ON public.savings_goals(id, user_id);

CREATE TABLE public.account_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  from_account_id UUID NOT NULL,
  to_account_id UUID NOT NULL,
  savings_goal_id UUID,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_account_id <> to_account_id),
  UNIQUE (id, user_id),
  FOREIGN KEY (from_account_id, user_id) REFERENCES public.financial_accounts(id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (to_account_id, user_id) REFERENCES public.financial_accounts(id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (savings_goal_id, user_id) REFERENCES public.savings_goals(id, user_id) ON DELETE SET NULL (savings_goal_id)
);
ALTER TABLE public.savings_transactions ADD COLUMN account_transfer_id UUID UNIQUE;
ALTER TABLE public.savings_transactions ADD CONSTRAINT savings_transactions_account_transfer_owner_fkey
  FOREIGN KEY (account_transfer_id, user_id) REFERENCES public.account_transfers(id, user_id) ON DELETE CASCADE;

CREATE OR REPLACE FUNCTION public.record_account_transfer_savings_contribution()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public
AS $$
BEGIN
  IF NEW.savings_goal_id IS NOT NULL THEN
    INSERT INTO public.savings_transactions (user_id, savings_goal_id, amount, date, notes, account_transfer_id)
    VALUES (NEW.user_id, NEW.savings_goal_id, NEW.amount, NEW.date, 'Contribution from account transfer', NEW.id);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER record_account_transfer_savings_contribution_on_insert
  AFTER INSERT ON public.account_transfers FOR EACH ROW EXECUTE FUNCTION public.record_account_transfer_savings_contribution();
ALTER TABLE public.account_transfers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can manage their own account transfers" ON public.account_transfers FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.financial_accounts, public.account_transfers TO authenticated;
CREATE INDEX financial_accounts_user_active_idx ON public.financial_accounts(user_id, is_active);
CREATE INDEX account_transfers_user_date_idx ON public.account_transfers(user_id, date DESC);
CREATE INDEX account_transfers_from_account_idx ON public.account_transfers(from_account_id);
CREATE INDEX account_transfers_to_account_idx ON public.account_transfers(to_account_id);
CREATE UNIQUE INDEX financial_accounts_one_default_per_user_idx ON public.financial_accounts(user_id) WHERE is_default;

CREATE OR REPLACE FUNCTION public.set_default_financial_account(p_account_id UUID)
RETURNS VOID LANGUAGE plpgsql SET search_path = public
AS $$
BEGIN
  IF p_account_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.financial_accounts WHERE id = p_account_id AND user_id = auth.uid() AND is_active
  ) THEN
    RAISE EXCEPTION 'Account not found or inactive';
  END IF;
  UPDATE public.financial_accounts SET is_default = FALSE WHERE user_id = auth.uid() AND is_default;
  IF p_account_id IS NOT NULL THEN
    UPDATE public.financial_accounts SET is_default = TRUE WHERE id = p_account_id AND user_id = auth.uid();
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.set_default_financial_account(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_default_financial_account(UUID) TO authenticated;

CREATE POLICY "Users can upload their own profile photos" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid()::text));
CREATE POLICY "Users can update their own profile photos" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid()::text))
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid()::text));
CREATE POLICY "Users can delete their own profile photos" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (SELECT auth.uid()::text));

NOTIFY pgrst, 'reload schema';