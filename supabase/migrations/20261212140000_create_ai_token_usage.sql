CREATE TABLE IF NOT EXISTS public.ai_token_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens INTEGER NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  total_tokens INTEGER NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_token_usage_user_created_idx
  ON public.ai_token_usage (user_id, created_at DESC);

ALTER TABLE public.ai_token_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_token_usage FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.ai_token_usage TO authenticated;
CREATE POLICY "Users can view their own AI token usage"
  ON public.ai_token_usage FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.ai_token_usage;
  END IF;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END;
$$;

NOTIFY pgrst, 'reload schema';
