// @ts-nocheck
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// Child rows first, then parents. Every table is scoped by user_id except
// profiles/admin_users/user_roles which are keyed the same way in this schema.
const USER_TABLES = [
  'push_send_log',
  'push_subscriptions',
  'notification_preferences',
  'ai_insights_cache',
  'ai_token_usage',
  'ai_chat_messages',
  'ai_user_memories',
  'account_transfers',
  'investment_asset_events',
  'investment_asset_details',
  'investment_transactions',
  'savings_transactions',
  'expense_entries',
  'income_entries',
  'investment_entries',
  'savings_goals',
  'budget_categories',
  'notes',
  'financial_accounts',
  'messages',
  'conversation_participants',
  'user_feature_overrides',
  'user_subscriptions',
  'user_preferences',
  'user_roles',
  'admin_users',
  'profiles',
];

function jwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

// The OTP code itself is verified by Supabase Auth in the app
// (auth.verifyOtp), which mints a fresh session. Require that session to
// carry a recent OTP authentication method so a stolen long-lived session
// alone cannot delete the account.
function hasRecentOtpAuth(token: string): boolean {
  const payload = jwtPayload(token);
  const amr = Array.isArray(payload?.amr) ? payload.amr : [];
  const nowSeconds = Math.floor(Date.now() / 1000);
  return amr.some((entry: any) => {
    const method = typeof entry === 'string' ? entry : entry?.method;
    const timestamp = typeof entry === 'object' ? Number(entry?.timestamp) : NaN;
    if (!['otp', 'magiclink', 'email'].includes(String(method))) return false;
    // Entries without a timestamp are accepted only if the token itself is
    // freshly issued (iat within 15 minutes).
    const issuedAt = Number(payload?.iat);
    const authTime = Number.isFinite(timestamp) ? timestamp : issuedAt;
    return Number.isFinite(authTime) && nowSeconds - authTime <= 15 * 60;
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) return json({ error: 'Sign in again and retry.' }, 401);

  let body: any = {};
  try { body = await req.json(); } catch { /* handled below */ }
  if (body?.confirmation !== 'DELETE') {
    return json({ error: 'Type DELETE to confirm account deletion.' }, 400);
  }
  if (!hasRecentOtpAuth(token)) {
    return json({ error: 'Email OTP verification expired. Request a new code and try again.' }, 403);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) return json({ error: 'Server is not configured.' }, 500);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: userData, error: userError } = await admin.auth.getUser(token);
  const user = userData?.user;
  if (userError || !user) return json({ error: 'Session is invalid. Sign in again and retry.' }, 401);

  // Delete profile photos first (best effort; storage must not block deletion).
  try {
    const { data: files } = await admin.storage.from('avatars').list(user.id, { limit: 1000 });
    const paths = (files || []).filter((f: any) => f?.name).map((f: any) => `${user.id}/${f.name}`);
    if (paths.length) await admin.storage.from('avatars').remove(paths);
  } catch { /* ignore */ }

  const failures: string[] = [];
  for (const table of USER_TABLES) {
    const { error } = await admin.from(table).delete().eq('user_id', user.id);
    if (!error) continue;
    // Tolerate tables/columns that do not exist in this deployment.
    const message = String(error.message || '');
    const code = String((error as any).code || '');
    if (code === '42P01' || code === '42703' || /does not exist|schema cache/i.test(message)) continue;
    failures.push(`${table}: ${message}`);
  }

  if (failures.length) {
    return json({
      error: 'Some data could not be deleted, so your account was kept. Please retry or contact support@xpenzy.in.',
      failures,
    }, 500);
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
  if (deleteError) {
    return json({
      error: 'Your data was deleted but the login could not be removed. Contact support@xpenzy.in to finish.',
      detail: deleteError.message,
    }, 500);
  }

  return json({ ok: true, deleted: true });
});
