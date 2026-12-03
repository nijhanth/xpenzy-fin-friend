CREATE TABLE IF NOT EXISTS public.user_subscriptions (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL DEFAULT 'free'
    CONSTRAINT user_subscriptions_plan_check CHECK (plan IN ('free', 'premium')),
  billing_interval TEXT
    CONSTRAINT user_subscriptions_billing_interval_check
      CHECK (billing_interval IS NULL OR billing_interval = 'monthly'),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  CONSTRAINT user_subscriptions_plan_interval_check
    CHECK (
      (plan = 'free' AND billing_interval IS NULL)
      OR (plan = 'premium' AND billing_interval = 'monthly')
    )
);

ALTER TABLE public.user_subscriptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_subscriptions FROM anon, authenticated;
GRANT SELECT ON TABLE public.user_subscriptions TO authenticated;

DROP POLICY IF EXISTS "Users can view their own subscription" ON public.user_subscriptions;
CREATE POLICY "Users can view their own subscription"
  ON public.user_subscriptions
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.create_free_subscription_for_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.user_subscriptions (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.create_free_subscription_for_new_user() FROM PUBLIC;

DROP TRIGGER IF EXISTS on_auth_user_created_assign_free_subscription ON auth.users;
CREATE TRIGGER on_auth_user_created_assign_free_subscription
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.create_free_subscription_for_new_user();

INSERT INTO public.user_subscriptions (user_id)
SELECT id
FROM auth.users
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.admin_overview()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF NOT COALESCE(public.is_admin(), false) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'total_users', (SELECT count(*) FROM auth.users),
    'verified_users', (
      SELECT count(*)
      FROM auth.users
      WHERE email_confirmed_at IS NOT NULL
    ),
    'new_users_7d', (
      SELECT count(*)
      FROM auth.users
      WHERE created_at >= now() - interval '7 days'
    ),
    'free_users', (
      SELECT count(*)
      FROM auth.users AS u
      LEFT JOIN public.user_subscriptions AS s ON s.user_id = u.id
      WHERE COALESCE(s.plan, 'free') = 'free'
    ),
    'premium_users', (
      SELECT count(*)
      FROM auth.users AS u
      JOIN public.user_subscriptions AS s ON s.user_id = u.id
      WHERE s.plan = 'premium'
    ),
    'users', COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', u.id,
            'email', u.email,
            'name', COALESCE(
              u.raw_user_meta_data ->> 'display_name',
              u.raw_user_meta_data ->> 'full_name',
              u.raw_user_meta_data ->> 'name'
            ),
            'created_at', u.created_at,
            'last_sign_in_at', u.last_sign_in_at,
            'verified', u.email_confirmed_at IS NOT NULL,
            'is_admin',
              COALESCE((u.raw_app_meta_data ->> 'role') = 'admin', false)
              OR EXISTS (
                SELECT 1
                FROM public.admin_users AS au
                WHERE au.user_id = u.id
              ),
            'plan', COALESCE(s.plan, 'free'),
            'billing_interval', s.billing_interval
          )
          ORDER BY u.created_at DESC
        )
        FROM auth.users AS u
        LEFT JOIN public.user_subscriptions AS s ON s.user_id = u.id
      ),
      '[]'::jsonb
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_overview() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_overview() TO authenticated;

NOTIFY pgrst, 'reload schema';
