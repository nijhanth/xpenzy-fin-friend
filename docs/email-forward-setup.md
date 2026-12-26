# Email-forward auto-add — setup

User flow: bank/UPI email → Gmail filter forwards only debit/credit alerts →
private `u-<token>@add.xpenzy.in` → Cloudflare Email Worker → Supabase edge
function `email-inbound` → **Waiting Approvals** → user taps Confirm.
Trusted merchants auto-save only if the user turns it ON in
Settings → Email auto-add (default OFF) and marks the shop Trusted.

Cost: free. Cloudflare Email Routing/Workers free tier + rule parser (no AI).
Direct Gmail API reading is NOT used (Google security assessment cost avoided).

## One-time owner setup (do in this order)

1. **SQL**: run `supabase/migrations/20261222150000_email_forward_auto_add.sql`,
   then `supabase/migrations/20261222234500_email_connections_bank_mappings.sql`
   (multi-email connections + per-email bank mappings; existing single
   address is preserved as the first connection)
   in Supabase SQL editor (project `vlafgohsqzhzqtcmlapt`).
2. **Edge function**: deploy `supabase/functions/email-inbound`
   (the current version needs the second migration run first)
   (`verify_jwt = false` is set in `supabase/config.toml`; the function checks
   the `x-email-secret` header itself). Set secret:
   `EMAIL_INBOUND_SECRET` = a long random value.
3. **Cloudflare DNS — subdomain only, Zoho safe**:
   - Do NOT change MX records of `xpenzy.in` (Zoho: support@ / nijhanth@ keep working).
   - Cloudflare dashboard → xpenzy.in → Email → Email Routing → enable for
     subdomain `add.xpenzy.in` only. Cloudflare adds MX + SPF TXT records for
     `add` (e.g. `route1.mx.cloudflare.net` priority 10 etc.). Verify the new
     records are named `add`, never `@`.
   - Workers → create Worker from `docs/cloudflare-email-worker.js`, set
     secrets `EMAIL_INBOUND_URL`
     (`https://vlafgohsqzhzqtcmlapt.supabase.co/functions/v1/email-inbound`)
     and `EMAIL_INBOUND_SECRET` (same value as step 2).
   - Email Routing → Routing rules → catch-all for `add.xpenzy.in` → send to
     that Worker.
4. **Test**: Settings → Email auto-add → copy private address → send a test
   mail `Rs.254 debited from ICICI Bank via UPI to ZEPTO on 22-12-2026` to it →
   entry appears in More → Waiting Approvals → Confirm saves Groceries expense.
   Send it again → duplicate is dropped (same fingerprint).

## User setup (shown in app)

Settings → Email auto-add → **Connected emails**: Add email (enter the Gmail
address), copy THAT email's own private address, and set up its Gmail
forwarding + filter with the steps/filter text shown under it. Each Gmail
has a separate private address, Active/Paused status and bank mappings
(bank name + last 4 → Xpenzy account, add/edit/remove under **Banks &
setup**). Banks seen in inbound mail but not mapped appear as "needs
account" there and in Waiting Approvals; selecting the account once
remembers it (including when the mail has no last 4). **Remove** rejects
future mail to that address and keeps old entries/history — also delete
the Gmail filter. **New private address** regenerates one email's address;
update Gmail forwarding + filter to match. Waiting Approvals shows amount,
bank ••last4 and the Gmail it came via.

## Safety notes

- Only `u-<token>@add.xpenzy.in` addresses are accepted; token is per
  connected email. Paused/removed/regenerated addresses are rejected by
  the edge function; old entries and history are never deleted.
- Full mail is never stored — only a 500-char excerpt on the pending row.
- Unparseable / non-transaction mail is dropped, never guessed.
- Duplicate guard: unique `(user_id, fingerprint)`; reference number when
  present, else type+amount+date+merchant.
- Gmail forwarding confirmation code is captured per connection into
  `email_forward_configs.gmail_confirm_code` and shown under that email.
- Bank mappings are RLS-protected per user; composite FKs stop a mapping
  or pending row pointing at another user's connection/account. No
  secrets on the client — `EMAIL_INBOUND_SECRET` stays server-side.
