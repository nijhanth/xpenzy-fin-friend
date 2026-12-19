# Xpenzy — Personal Finance Manager

Xpenzy tracks income, expenses, savings, investments, and budgets. The main app
is a React/TypeScript SPA backed by Supabase and deployed to Cloudflare Pages
at [xpenzy.in](https://xpenzy.in).

## Local development

Requires Node.js, npm, and Docker Desktop. The development command starts the
local Supabase stack and serves its Edge Functions before Vite.

```sh
npm ci
npm run dev
```

To enable local AI features, configure `GEMINI_API_KEY` in
`supabase/functions/.env`.

## What technologies are used for this project?

This project is built with:

- Vite
- TypeScript
- React
- shadcn-ui
- Tailwind CSS

## Financial accounts

Users can manage bank, cash, and wallet accounts in **Settings → Accounts**, choose a default account for new transactions, and optionally assign accounts to income, expenses, savings contributions, and investment contributions. The selected default can be changed for each transaction. Transfers between a user's own accounts update tracked balances without being counted as income or expenses. Transfers can optionally be linked to savings goals.

Account tracking is manual and does not connect to banks or initiate payments. Branch names and IFSC codes are optional reference details; full account numbers are not collected. Apply the pending Supabase migrations before enabling account features.

Use **Settings → Reset Financial Data** to delete accounts, transactions, savings goals, investments, budgets, notes, transfers, and AI history. This does not delete the login, profile, or app preferences. **Privacy & Security → Reset Privacy Preferences** only restores privacy and display preferences; it does not delete financial data.

The Savings page derives available bank balance from active accounts and their opening balances and assigned transactions. There is no separate savings-page starting balance to avoid duplicate balance entry.

Savings goals are created with a target and a zero balance. Record money through **Add Money** and select the account it comes from; each contribution is linked to that account, while the goal total aggregates contributions. Assigning existing savings earmarks part of the unallocated balance across active accounts and does not change any account balance.

## Deploying to Cloudflare Pages

The main app is deployed from the `main` branch through Cloudflare Pages.
Configure the project with build command `npm run build`, output directory
`dist`, and the public build variables `VITE_SUPABASE_URL` and
`VITE_SUPABASE_PUBLISHABLE_KEY`. Attach `xpenzy.in` to the Pages project in
Cloudflare.

Scheduled functions continue to run in Supabase. Configure
`XPENZY_CRON_SECRET` there for cron authorization; existing installations can
keep their current secret name during migration.

Installed app updates are checked when Xpenzy opens or returns to the foreground, and periodically while it is open. The dashboard shows an **Update now** button when a published update is ready; otherwise it shows that the app is up to date and allows a manual check.

### Deploying the AI assistant

The AI assistant uses Gemini 3.1 Flash-Lite through Google's OpenAI-compatible Gemini API. Add your Gemini API key as the `GEMINI_API_KEY` Edge Function secret in the Supabase project, then deploy the function:

```sh
supabase functions deploy ai-assistant --project-ref vlafgohsqzhzqtcmlapt
```

The function validates the user's access token itself, so its `verify_jwt` gateway setting is disabled in `supabase/config.toml`.
In chat, explicit requests to create or change an expense budget or record an expense are saved to the signed-in user's financial data; the assistant confirms only after the database write succeeds.
Chat history is stored per user in Supabase, with up to 20 recent messages retained and an estimated 6,000-token context limit per AI request. When AI personalization is enabled in Settings, the assistant may store up to 20 stable, non-sensitive preferences or facts in a separate per-user memory table for future chats. Users can review, disable, or clear these memories; they are not used to train Gemini.

Apply pending database migrations to the same project so expense and budget fields, including the private AI chat history and memory tables and the AI-memory preference, stay in sync with the app:

```sh
supabase db push --project-ref vlafgohsqzhzqtcmlapt
```
