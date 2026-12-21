# Optional Self-Hosted Cloud Sync Guide

MissingX runs **100% offline** by default. Only follow this guide if you want multi-device or family-member synchronization backed by your own Supabase project.

## 1. Initialize Database & RLS Policies

In your Supabase SQL Editor (`https://supabase.com/dashboard/project/<YOUR_PROJECT_REF>/sql`), execute the included SQL files in order:

1. `cloud-setup.sql` — creates household/item tables, private photo bucket (`hk-photos`), RPC helpers (`hk_connect`, `hk_invite`), and strict Row-Level Security policies (anonymous access disabled).
2. `supabase/migrations/20261211034109_missingx_item_events.sql` — adds the append-only edit/migration audit log table and automatic cleanup trigger.
3. *(Optional)* `cloud-verify.sql` — runs an isolated RLS & tenant-isolation self-test inside a transaction that rolls back cleanly without leaving test data.

Keep the `hk-photos` storage bucket **private**.

## 2. Configure Email Sign-In (Link or 8-Digit OTP)

In your Supabase project (**Authentication → Providers → Email**):

- Enable **Email**, **Magic Links**, and **Email OTP**.
- Set **Email OTP length** to `8` if you want numeric login codes.
- *(Optional)* Under **Authentication → Email Templates**, add `{{ .Token }}` to **Magic Link** and **Confirm signup** (a clean HTML template is included in `supabase/MissingX-email.html`).
- For family members outside your project team, configure custom SMTP under **Authentication → Emails → SMTP Settings**.

## 3. Inject Public Client Config at Build Time

Copy `app/.env.example` to `app/.env` and fill in your **public client** credentials only:

```env
VITE_SUPABASE_URL=https://<YOUR_PROJECT_REF>.supabase.co
VITE_SUPABASE_ANON_KEY=<YOUR_PUBLISHABLE_OR_ANON_KEY>
```

> Never embed `service_role` or admin keys in the mobile app.

Rebuild with `npm run sync` and compile your APK or unsigned IPA. Once signed in under **Me → Cloud Sync**, the household owner can generate a single-use 24-hour invite code for trusted family members. The publishable/anon key must be supplied at build time and is never committed to this repository.
