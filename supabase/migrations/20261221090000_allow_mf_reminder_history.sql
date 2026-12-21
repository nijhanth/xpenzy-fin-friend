-- A recurring MF/SIP reminder must keep every month's contribution linked
-- as history, so linked_note_id cannot be unique on investment_transactions.
DROP INDEX IF EXISTS public.investment_transactions_linked_note_id_key;

CREATE INDEX IF NOT EXISTS investment_transactions_linked_note_id_idx
  ON public.investment_transactions (linked_note_id)
  WHERE linked_note_id IS NOT NULL;
