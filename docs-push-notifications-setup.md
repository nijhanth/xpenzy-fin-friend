# Xpenzy mobile push setup (one time)

1. Generate keys on your Windows PC (do not share private key):
   `node scripts/generate-vapid.mjs`
2. Put `VITE_VAPID_PUBLIC_KEY=...` in `.env.local` and in Cloudflare Pages environment variables.
3. Set Supabase secrets (use values printed by script):
   `npx.cmd supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... PUSH_CRON_SECRET=...`
4. Database + function:
   `npx.cmd supabase db push`
   `npx.cmd supabase functions deploy send-push-notifications`
5. In Supabase Dashboard → SQL Editor, enable pg_cron + pg_net extensions, then schedule every minute.
   Replace YOUR_PUSH_CRON_SECRET with same secret from step 3:

```sql
select cron.schedule(
  'xpenzy-push-every-minute',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://vlafgohsqzhzqtcmlapt.supabase.co/functions/v1/send-push-notifications',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret','YOUR_PUSH_CRON_SECRET'),
    body := '{}'::jsonb
  );
  $$
);
```

6. Open installed Xpenzy on iPhone → Settings → Notifications → Enable notifications.
   It should say "Mobile push connected". Set daily time 2 minutes ahead, close app, wait.
