CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE user_id = auth.uid()
  )
  OR COALESCE(
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin',
    false
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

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
    'users', COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', u.id,
            'email', COALESCE(u.email, p.email),
            'name', COALESCE(
              p.display_name,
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
                FROM public.user_roles AS ur
                WHERE ur.user_id = u.id
                  AND ur.role = 'admin'::public.app_role
              )
              OR EXISTS (
                SELECT 1
                FROM public.admin_users AS au
                WHERE au.user_id = u.id
              )
          )
          ORDER BY u.created_at DESC
        )
        FROM auth.users AS u
        LEFT JOIN public.profiles AS p ON p.user_id = u.id
      ),
      '[]'::jsonb
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_overview() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_overview() TO authenticated;

NOTIFY pgrst, 'reload schema';
