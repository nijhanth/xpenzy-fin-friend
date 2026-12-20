-- 20261219120000 revoked EXECUTE on create_investment_asset_details
-- without re-granting it, so authenticated users got
-- "permission denied for function create_investment_asset_details"
-- when saving a detailed (e.g. Custom) investment.
REVOKE ALL ON FUNCTION public.create_investment_asset_details(UUID, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_investment_asset_details(UUID, TEXT, TEXT, BOOLEAN) TO authenticated;
NOTIFY pgrst, 'reload schema';
