// Admin-only: turn a pasted share / webpage link into a direct ad image URL.
// verify_jwt = true (config.toml) plus an explicit is_admin() check, so this
// can never be used as an open fetch proxy by normal users or the public.
// @ts-nocheck
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { resolveAdImage, ResolverError } from './resolver.ts';

const ALLOWED_ORIGINS = new Set([
  'https://admin.xpenzy.in',
  'https://xpenzy.in',
  'https://www.xpenzy.in',
]);

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://admin.xpenzy.in',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });

// All A/AAAA answers must be public (checked in resolver.ts) — this stops a
// public-looking hostname that resolves to 127.0.0.1 / 169.254.169.254 / LAN.
async function dnsLookup(hostname: string): Promise<string[]> {
  const [a, aaaa] = await Promise.allSettled([
    Deno.resolveDns(hostname, 'A'),
    Deno.resolveDns(hostname, 'AAAA'),
  ]);
  const addresses: string[] = [];
  if (a.status === 'fulfilled') addresses.push(...a.value);
  if (aaaa.status === 'fulfilled') addresses.push(...aaaa.value);
  if (!addresses.length) throw new Error('DNS lookup failed');
  return addresses;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);

  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) return json(req, { error: 'Sign in again and retry.' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!supabaseUrl || !anonKey) return json(req, { error: 'Server is not configured.' }, 500);

  // Act as the signed-in user so is_admin() sees their real identity.
  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userData?.user) return json(req, { error: 'Session is invalid. Sign in again and retry.' }, 401);
  const { data: isAdmin, error: adminError } = await supabase.rpc('is_admin');
  if (adminError || isAdmin !== true) {
    return json(req, { error: 'Only the admin account can load images from links.' }, 403);
  }

  let body: any = {};
  try { body = await req.json(); } catch { /* handled below */ }
  const url = typeof body?.url === 'string' ? body.url.trim() : '';
  if (!url || url.length > 2048) return json(req, { error: 'Paste a full https:// link.' }, 400);

  try {
    const resolved = await resolveAdImage(url, { dnsLookup });
    return json(req, resolved);
  } catch (error) {
    if (error instanceof ResolverError) return json(req, { error: error.message }, error.status);
    console.error('resolve-ad-image failed:', error);
    return json(req, { error: 'Could not load an image from that link. Upload the image instead.' }, 502);
  }
});
