CREATE TABLE public.ai_insights_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  focus text NOT NULL CHECK (focus IN ('expenses', 'budget', 'income', 'savings', 'investments', 'notes')),
  period text NOT NULL CHECK (period IN ('week', 'month')),
  language text NOT NULL CHECK (language IN ('en', 'hi', 'ta', 'te')),
  content text NOT NULL DEFAULT '' CHECK (char_length(content) <= 20000),
  generated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, focus, period, language)
);

ALTER TABLE public.ai_insights_cache ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own cached AI insights"
  ON public.ai_insights_cache FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own cached AI insights"
  ON public.ai_insights_cache FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own cached AI insights"
  ON public.ai_insights_cache FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE ON public.ai_insights_cache TO authenticated;
