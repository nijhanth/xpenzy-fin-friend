-- Equity/ETF screenshot options: Portfolio and Current Market Price source.
-- Demat Broker is a broker name only; demat/client/account IDs remain blocked.
ALTER TABLE public.investment_asset_details
  ADD COLUMN IF NOT EXISTS portfolio_name TEXT,
  ADD COLUMN IF NOT EXISTS price_source TEXT DEFAULT 'manual';

UPDATE public.investment_asset_details
SET portfolio_name = CASE asset_kind
      WHEN 'etf' THEN 'Indian ETF'
      WHEN 'equity' THEN 'Indian Equity'
      ELSE portfolio_name
    END,
    price_source = COALESCE(price_source, 'manual')
WHERE asset_kind IN ('equity', 'etf');

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='investment_asset_details_price_source_check') THEN
    ALTER TABLE public.investment_asset_details
      ADD CONSTRAINT investment_asset_details_price_source_check
      CHECK (price_source IS NULL OR price_source IN ('live', 'manual'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.update_investment_asset_metadata(
  target_investment_id UUID, target_metadata JSONB
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE owner_id UUID := auth.uid(); clean_last_four TEXT;
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Authentication is required.' USING ERRCODE='28000'; END IF;
  IF target_metadata IS NULL OR jsonb_typeof(target_metadata) <> 'object' THEN
    RAISE EXCEPTION 'Invalid investment details.' USING ERRCODE='22023';
  END IF;
  clean_last_four := NULLIF(regexp_replace(COALESCE(target_metadata->>'last_four',''), '[^0-9]', '', 'g'), '');
  IF clean_last_four IS NOT NULL AND length(clean_last_four) <> 4 THEN
    RAISE EXCEPTION 'Only last 4 digits can be saved.' USING ERRCODE='22023';
  END IF;
  IF COALESCE(length(target_metadata->>'symbol'),0) > 30
     OR COALESCE(length(target_metadata->>'exchange'),0) > 20
     OR COALESCE(length(target_metadata->>'broker'),0) > 80
     OR COALESCE(length(target_metadata->>'portfolio_name'),0) > 80
     OR COALESCE(length(target_metadata->>'bank_name'),0) > 80
     OR (target_metadata->>'symbol' ~ '[0-9]{8,}')
     OR (target_metadata->>'broker' ~ '[0-9]{8,}')
     OR (target_metadata->>'portfolio_name' ~ '[0-9]{8,}')
     OR (target_metadata->>'bank_name' ~ '[0-9]{8,}')
     OR (target_metadata ? 'price_source'
         AND COALESCE(NULLIF(target_metadata->>'price_source',''),'manual') NOT IN ('live','manual')) THEN
    RAISE EXCEPTION 'Do not save account, demat or client IDs.' USING ERRCODE='22023';
  END IF;
  UPDATE public.investment_asset_details SET
    unit_label = COALESCE(NULLIF(btrim(target_metadata->>'unit_label'),''), unit_label),
    purity = CASE WHEN target_metadata ? 'purity' THEN NULLIF(btrim(target_metadata->>'purity'),'') ELSE purity END,
    asset_kind = CASE WHEN target_metadata ? 'asset_kind' THEN NULLIF(target_metadata->>'asset_kind','') ELSE asset_kind END,
    symbol = CASE WHEN target_metadata ? 'symbol' THEN NULLIF(upper(btrim(target_metadata->>'symbol')),'') ELSE symbol END,
    exchange = CASE WHEN target_metadata ? 'exchange' THEN NULLIF(upper(btrim(target_metadata->>'exchange')),'') ELSE exchange END,
    broker = CASE WHEN target_metadata ? 'broker' THEN NULLIF(btrim(target_metadata->>'broker'),'') ELSE broker END,
    portfolio_name = CASE WHEN target_metadata ? 'portfolio_name' THEN NULLIF(btrim(target_metadata->>'portfolio_name'),'') ELSE portfolio_name END,
    price_source = CASE WHEN target_metadata ? 'price_source' THEN COALESCE(NULLIF(target_metadata->>'price_source',''),'manual') ELSE price_source END,
    bank_name = CASE WHEN target_metadata ? 'bank_name' THEN NULLIF(btrim(target_metadata->>'bank_name'),'') ELSE bank_name END,
    last_four = CASE WHEN target_metadata ? 'last_four' THEN clean_last_four ELSE last_four END,
    monthly_amount = CASE WHEN target_metadata ? 'monthly_amount' THEN NULLIF(target_metadata->>'monthly_amount','')::NUMERIC ELSE monthly_amount END,
    tenure_months = CASE WHEN target_metadata ? 'tenure_months' THEN NULLIF(target_metadata->>'tenure_months','')::INTEGER ELSE tenure_months END,
    annual_rate = CASE WHEN target_metadata ? 'annual_rate' THEN NULLIF(target_metadata->>'annual_rate','')::NUMERIC ELSE annual_rate END,
    maturity_date = CASE WHEN target_metadata ? 'maturity_date' THEN NULLIF(target_metadata->>'maturity_date','')::DATE ELSE maturity_date END,
    maturity_amount = CASE WHEN target_metadata ? 'maturity_amount' THEN NULLIF(target_metadata->>'maturity_amount','')::NUMERIC ELSE maturity_amount END,
    status = CASE WHEN target_metadata ? 'status' THEN COALESCE(NULLIF(target_metadata->>'status',''),'active') ELSE status END,
    default_account_id = CASE WHEN target_metadata ? 'default_account_id' THEN NULLIF(target_metadata->>'default_account_id','')::UUID ELSE default_account_id END
  WHERE investment_id = target_investment_id AND user_id = owner_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Detailed investment not found.' USING ERRCODE='P0002'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.update_investment_asset_metadata(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_investment_asset_metadata(UUID, JSONB) TO authenticated;
