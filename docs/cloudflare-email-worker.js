// Cloudflare Email Worker for add.xpenzy.in ONLY.
// Deploy as a Worker with an Email Routing catch-all rule on the
// add.xpenzy.in subdomain. Do NOT attach it to xpenzy.in itself:
// support@xpenzy.in / nijhanth@xpenzy.in stay on Zoho MX, untouched.
//
// Worker secrets (wrangler secret put / dashboard):
//   EMAIL_INBOUND_URL    https://vlafgohsqzhzqtcmlapt.supabase.co/functions/v1/email-inbound
//   EMAIL_INBOUND_SECRET same value as the Supabase edge function secret
//
// Free tier: Cloudflare Email Routing + Workers free plan covers this.

export default {
  async email(message, env) {
    const to = message.to || '';
    // Only private per-user addresses; anything else is rejected so the
    // subdomain cannot become an open mailbox.
    if (!/^u-[a-z0-9]{6,24}@add\.xpenzy\.in$/i.test(to)) {
      message.setReject('Unknown address');
      return;
    }

    const raw = await new Response(message.raw).text();
    const subject = message.headers.get('subject') || '';
    // Plain-text body: strip MIME headers/boundaries and HTML tags. The
    // edge function only needs amount/merchant/direction words.
    const text = raw
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/=\r?\n/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .slice(0, 20000);

    const response = await fetch(env.EMAIL_INBOUND_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-email-secret': env.EMAIL_INBOUND_SECRET,
      },
      body: JSON.stringify({ to, from: message.from || '', subject, text }),
    });

    if (!response.ok) {
      // Reject so Gmail retries instead of the entry being lost silently.
      message.setReject('Temporary failure, please retry');
    }
  },
};
