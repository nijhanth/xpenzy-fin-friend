// Shared Razorpay helpers for the payment edge functions.
// Secrets come only from Supabase function env (names, never values in
// code): RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET.
// The key id is public (Checkout needs it); the secrets never leave here.
// @ts-nocheck

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });

export const razorpayKeys = () => ({
  keyId: Deno.env.get('RAZORPAY_KEY_ID') || '',
  keySecret: Deno.env.get('RAZORPAY_KEY_SECRET') || '',
  webhookSecret: Deno.env.get('RAZORPAY_WEBHOOK_SECRET') || '',
});

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function razorpayApi(path: string, init: RequestInit = {}) {
  const { keyId, keySecret } = razorpayKeys();
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// Regular prices. subscription_plan_prices in the DB is the source the
// admin edits; these are only the fallback if a row is missing.
export const PLAN_FALLBACK = {
  standard: { priceInr: 49, months: 1 },
  premium: { priceInr: 119, months: 3 },
} as const;

export type PaidPlan = keyof typeof PLAN_FALLBACK;
export const isPaidPlan = (v: unknown): v is PaidPlan =>
  v === 'standard' || v === 'premium';

// Festival / lock prices are whole rupees: 40% off Rs.49 = Rs.29,
// 40% off Rs.119 = Rs.71 (matches the Christmas banner + price lock).
export const offerPriceInr = (regularInr: number, discountPercent: number) =>
  Math.max(1, Math.round(regularInr * (1 - discountPercent / 100)));
