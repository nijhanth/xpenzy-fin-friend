-- New-member offer is now a real checkout discount (lowest price wins:
-- regular vs new-member vs festival vs locked price), so payment_orders
-- must accept its discount_source label.
ALTER TABLE public.payment_orders
  DROP CONSTRAINT IF EXISTS payment_orders_discount_source_check;
ALTER TABLE public.payment_orders
  ADD CONSTRAINT payment_orders_discount_source_check
  CHECK (discount_source IN ('regular', 'new_member', 'festival', 'price_lock'));
