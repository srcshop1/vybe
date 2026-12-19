# VYBE

**Discover Your World.**

VYBE is a Next.js, TypeScript, Tailwind, and Supabase social-video product in active development. Its database objects use the `vybe_*` namespace to avoid changing the existing TrapRoom schema.

## Supabase connection and security

The browser uses only the Supabase publishable key; row-level security (RLS) is the authorization boundary. Never place a service-role key or other secret in browser code, `NEXT_PUBLIC_*` variables, or the Pages workflow.

The shared Supabase project also contains TrapRoom's `public.profiles` and other tables. VYBE uses separate objects such as `public.vybe_profiles`, `public.vybe_videos`, and `public.vybe_*` functions and triggers. The Auth trigger creates a VYBE profile only when signup metadata explicitly contains `vybe_profile: true`. Public signup cannot assign Owner or moderator roles.

For local development, copy `.env.example` to the git-ignored `.env.local` and set the public Supabase project URL and publishable key if needed.

## Run locally

```bash
npm ci
npm run dev
```

The current client routes include:

- `/feed` — RLS-visible published videos, short-lived signed media URLs, likes, follows, comments/replies, sharing, and authenticated view records.
- `/discover` — search for visible profiles and published video captions.
- `/profile` and `/settings` — profile view, basic profile/privacy editing, and private-account follow-request review.
- `/messages` — authenticated one-to-one conversations with server-validated idempotent sends and polling updates.
- `/series` — create, view, and manage ordered creator-owned collections of up to 30 published videos with RLS-protected visibility.
- `/notifications` — server-triggered follow, like, comment, and message notifications with read markers.
- `/moderator` — role-gated video/live report queues and a moderation action audit.
- `/owner` — role-gated live/store controls and per-gift/per-tier presentation settings.
- `/upload` — MP4/WebM/MOV validation, 50 MB limit, actual upload progress, and metadata creation after storage succeeds.
- `/live` — an early live/gift experience with gift-animation previews and a closed-purchase store notice.
- `/login`, `/auth/callback`, and `/reset-password` — VYBE email/password sign-in, signup, and password-reset flow; Google sign-in is intentionally omitted from the VYBE UI.

These are partial product surfaces, not a complete social network. Group messaging, broader discovery, and a full creator/moderation operations suite are not finished. Owner and moderator access is granted through trusted administrative procedures, never public signup. Some UI paths have not been exercised against real user accounts.

## Live, tokens, and purchases

No streaming provider is configured, so VYBE cannot broadcast or play a real live stream. Realtime publication membership exists, but the Supabase Realtime replication connection has not been confirmed. The Owner panel manages live-media availability (which remains blocked without a provider), store visibility, and gift-animation presentation. The live UI provides previews and a closed-purchase notice, not real streaming, gift transactions, payments, or withdrawals.

Token purchases and withdrawals are disabled. The required purchase notice is:

> Şu anda jeton satın alımları kapalıdır. Daha sonra tekrar deneyebilirsin.

Any seeded store prices are placeholders that have not been confirmed as commercial prices. Real payments, card collection, and withdrawals must remain disabled until payment-provider, authorization, legal, and fraud safeguards are complete.

## Database migrations

Local migrations match the connected project's recorded versions:

- `20261219114229` — `vybe_core_profiles`
- `20261219120339` — `vybe_live_wallet_gifts`
- `20261219120945` — `vybe_social_core`
- `20261219121211` — `vybe_profile_stats`
- `20261219121334` — `vybe_visibility_counts_fix`
- `20261219121351` — `vybe_enable_private_video_media`
- `20261219121833` — `vybe_messages_notifications`
- `20261219122431` — `vybe_owner_live_controls`
- `20261219122709` — `vybe_moderation_reports`
- `20261219123004` — `vybe_moderation_restore_behavior`
- `20261219130621` — `vybe_video_series`
- `20261219131026` — `secure_series_entry_inserts`
- `20261219131038` — `disable_wallet_purchases`
- `20261219131252` — `series_rpc_write_guard`

They create or adjust VYBE-prefixed tables, policies, constraints, and RPCs only. The private `vybe-videos` bucket is limited to 50 MiB and MP4, WebM, and QuickTime. Wallet balance writes are not granted to browser clients, series entries can be written only through the capped RPCs, and purchases and withdrawals remain disabled.

## Checks and deployment

Local validation passed: `npm run lint`, `npm run typecheck`, `npm test` (15 unit tests), and `npm run build`. The tests cover gift presentation logic only; this is not end-to-end or production-readiness coverage. Authentication, storage visibility with real accounts, and streaming remain unverified.

The repository contains a GitHub Actions Pages workflow for a static export at `https://srcshop1.github.io/vybe/`. Workflow configuration is present, but a successful deployment has not been verified. GitHub Pages does not run Next.js server routes or server actions; future privileged actions must use trusted Supabase-side functions and must not expose a service-role key.
