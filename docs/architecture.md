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
| AI (optional) | Direct `fetch` wrapper in `src/lib/gemini` | Summaries and coach chat, using the user's own Gemini key |
| Charts | Recharts | Stats and training load visualizations |
| Validation | Server-side guards; Zod in the manual run form | Manual input and API payload consistency |
| Exercise search | Fuse.js | Client-side exercise filtering |
| Offline | Custom service worker + IndexedDB | Page/data caching and workout draft recovery |

---

## Auth And Routing

- Supabase Auth handles login and session cookies.
- `src/proxy.ts` protects app routes and allows `/login`, `/auth/callback`, `/api/strava/webhook`, `/api/notifications/cron` and `/api/v1`. The last three check their own signature, secret or token.
- Server components and server actions use `@supabase/ssr`.
- Admin-only operations use `SUPABASE_SECRET_KEY` through `createAdminClient()`.

---

## PWA Behavior

- `public/manifest.json` makes the app installable.
- `public/sw.js` is registered only in production.
- The service worker (`public/sw.js`) serves static assets from cache first and pages from the network first, caches read-only Strava stream/zone API responses, and handles push notification display/clicks.
- On a slow connection it stops waiting and uses the saved copy, if there is one: after 3 seconds for page loads and Strava data, 8 seconds for in-app navigation. The network request carries on and updates the saved copy. `SavedCopyNotice` tells the user the page is a saved copy and refreshes it once when the newer version arrives.
- An updated service worker waits until the app is closed before taking over. Do not add `skipWaiting()`: in Safari it cuts off files that are still loading, and the page being opened fails.
- App files not used for 30 days are removed after the app has started. Saved in-app navigations and Strava data are each capped at 60 entries.
- Raising `CACHE_VERSION` deletes every saved page, so only do it when old copies would break.
- Workout session drafts and workouts waiting to sync are stored in IndexedDB (see [Session Flow](session-flow.md)). **Clear offline cache** in Settings does not touch them.
- Mobile layouts reserve bottom-nav and safe-area space; desktop uses a left sidebar.

### Crash Reports

- When an error screen appears, the error is saved on the device and sent to `/api/crash-reports`. If that fails, it is sent the next time the app opens.
- `src/instrumentation.ts` saves errors thrown on the server, because the browser only receives a digest for those.
- Both end up in `app_errors`, listed in Settings under **Recent problems**. Nothing goes to an outside service. Errors on signed-out pages only reach the server log, and development errors are not saved.

### Push Notifications

Web Push is opt-in from Settings and stores subscriptions in `push_subscriptions`.
Notification preferences live in `notification_preferences`.

Implemented notification types:

- Today's plan reminder.
- Pending Strava workout-link resolution.
- Same-day pending plan nudge.
- Weekly review.
- Weekly coach check-in (needs a Gemini key).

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

## Read-Only API

`/api/v1` lets other apps read a user's data with a personal access token from Settings: `/activities`, `/activities/{id}`, `/workouts`, `/workouts/{id}`, `/body-weight` and `/stats/weekly`. Tokens are stored as SHA-256 hashes and limited to 60 requests a minute.

---

## Navigation Structure

| Route | Purpose |
|---|---|
| `/dashboard` | Weekly overview, streak, checklist, muscle coverage, body weight |
| `/activity` | Feed of runs, rides, manual runs, and workouts |
| `/activity/[id]` | Activity detail, editable workouts, run streams |
| `/log` | Workout session flow, manual run, body weight |
| `/stats` | Workout, running, body, load, and plan tabs |
| `/coach` | Goals and AI coach chat |
| `/settings` | Profile, units, schedule, zones, notifications, Strava, Gemini key, export/import, API tokens |

---

## Constraints

- Single-user product shape; RLS still scopes every user-owned table by `auth.uid()`.
- No HealthKit dependency; Strava bridges supported devices.
- Insights are rule-based SQL and TypeScript. Gemini only writes text from numbers already computed, and everything else works without a key.
- Strava tokens are currently stored on `profiles`; server routes use them for Strava API requests.
