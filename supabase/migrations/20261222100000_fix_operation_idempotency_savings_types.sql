-- Repair: allow savings add/assign operation types in the idempotency
-- ledger. The savings_where_kept migration defined these types, but the
-- live database still has the older check constraint, so
-- add_savings_money_idempotent and assign_existing_savings_idempotent
-- fail when recording their result:
--   new row for relation "operation_idempotency" violates check
--   constraint "operation_idempotency_operation_type_check"
--
-- This migration is safe to run more than once. It drops every existing
-- CHECK constraint on operation_idempotency that references
-- operation_type, then recreates the canonical constraint with every
-- operation type used by the app / RPC wrappers:
--   withdraw_from_savings_goal   (savings withdrawal)
--   withdraw_from_investment     (investment withdrawal)
--   record_investment_asset_event
--   add_savings_money            (savings add where-kept)
--   assign_existing_savings      (savings assign where-kept)

DO $$
DECLARE
  constraint_record RECORD;
BEGIN
  FOR constraint_record IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.operation_idempotency'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%operation_type%'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.operation_idempotency DROP CONSTRAINT %I',
      constraint_record.conname
    );
  END LOOP;
END $$;

ALTER TABLE public.operation_idempotency
  ADD CONSTRAINT operation_idempotency_operation_type_check
  CHECK (operation_type IN (
    'withdraw_from_savings_goal',
    'withdraw_from_investment',
    'record_investment_asset_event',
    'add_savings_money',
    'assign_existing_savings'
  ));

NOTIFY pgrst, 'reload schema';
