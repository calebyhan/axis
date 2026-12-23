# Architecture

## Runtime Model

Axis is a Next.js PWA backed by Supabase. Strava pushes webhook events into a Next.js API route; the route fetches the current activity from Strava, then writes normalized rows into Supabase.

```
Watch / device
        ↓
     Strava
        ↓ OAuth + webhook
Next.js API routes / Server Actions
        ↓
Supabase Auth + Postgres + RLS
        ↓
Next.js / React PWA
```

The app avoids polling for normal sync. A manual sync endpoint exists as a fallback for recent Strava activities.

---

## Stack

| Layer | Technology | Purpose |
|---|---|---|
| App | Next.js App Router / React | Routing, UI, server components |
| Backend | API routes + Server Actions | Strava OAuth/webhooks, mutations, cache revalidation |
| Database/Auth | Supabase Postgres, Auth, RLS | User rows, activity storage, auth session handling |
| Strava API | Direct `fetch` wrapper in `src/lib/strava` | Token refresh, activity fetches, streams, zones |
| Charts | Recharts | Stats and training load visualizations |
| Validation | Server-side guards + Zod dependency | Manual input and API payload consistency |
| Exercise search | Fuse.js | Client-side exercise filtering |
| Offline | Custom service worker + IndexedDB | Page/data caching and workout draft recovery |

---

## Auth And Routing

- Supabase Auth handles login and session cookies.
- `src/proxy.ts` protects app routes and allows `/login`, `/auth/callback`, and `/api/strava/webhook`.
- Server components and server actions use `@supabase/ssr`.
- Admin-only operations use `SUPABASE_SECRET_KEY` through `createAdminClient()`.

---

## PWA Behavior

- `public/manifest.json` makes the app installable.
- `public/sw.js` is registered only in production.
- The service worker cache-firsts static assets, network-firsts pages, caches read-only Strava stream/zone API responses, and handles push notification display/clicks.
- Workout session drafts are stored in IndexedDB (`axis/session_drafts`) and can be cleared from Settings.
- Mobile layouts reserve bottom-nav and safe-area space; desktop uses a left sidebar.

### Push Notifications

Web Push is opt-in from Settings and stores subscriptions in `push_subscriptions`.
Notification preferences live in `notification_preferences`.

Implemented notification types:

- Today's plan reminder.
- Pending Strava workout-link resolution.
- Same-day pending plan nudge.
- Weekly review.

Scheduled notifications are produced by `GET /api/notifications/cron`, which is intended to be called by an external free scheduler such as cron-job.org using `Authorization: Bearer <CRON_SECRET>`.
On iOS/iPadOS, Web Push requires the PWA to be added to the Home Screen.
Generate VAPID keys with `npx web-push generate-vapid-keys` and set `NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY` plus `WEB_PUSH_PRIVATE_KEY`.

Recommended cron-job.org setup:

- URL: `https://<your-domain>/api/notifications/cron`
- Method: `GET`
- Schedule: every 15 minutes
- Header: `Authorization: Bearer <CRON_SECRET>`

Scheduled notifications are deduped by type and date/week. Repeated manual cron calls on the same day can return `skipped: "duplicate"` after the first successful delivery.

---

## Dashboard Data

`getDashboardData()` in `src/lib/queries/dashboard.ts` reads each table once, for the widest range any card needs, and derives every card from those rows. When adding a card, derive it from the existing rows or widen a query instead of adding another. `src/lib/__tests__/dashboard-data.test.ts` fails if a table is read twice in one load.

---

## Navigation Structure

| Route | Purpose |
|---|---|
| `/dashboard` | Weekly overview, streak, checklist, muscle coverage, body weight |
| `/activity` | Feed of runs, rides, manual runs, and workouts |
| `/activity/[id]` | Activity detail, editable workouts, run streams |
| `/log` | Workout session flow, manual run, body weight |
| `/stats` | Workout, running, body, load, and plan tabs |
| `/settings` | Profile, units, schedule, Strava, export, offline cache |

---

## Constraints

- Single-user product shape; RLS still scopes every user-owned table by `auth.uid()`.
- No HealthKit dependency; Strava bridges supported devices.
- No LLM APIs; insights are rule-based SQL and TypeScript.
- Strava tokens are currently stored on `profiles`; server routes use them for Strava API requests.
