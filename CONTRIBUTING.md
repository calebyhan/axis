# Running Axis Locally

## Prerequisites

- Node.js matching `package.json`: `>=22.13.0 <23` or `>=24`
- [Supabase CLI](https://supabase.com/docs/guides/cli)
- A [Supabase project](https://supabase.com/dashboard)
- [ngrok](https://ngrok.com/) for local Strava webhook testing
- A Strava API app from [strava.com/settings/api](https://www.strava.com/settings/api)

---

## 1. Clone & Install

```bash
git clone <repo-url>
cd axis
npm install
```

---

## 2. Environment Variables

Create `.env.local`:

```env
NEXT_PUBLIC_APP_URL=http://localhost:3000

NEXT_PUBLIC_SUPABASE_URL=your-supabase-project-url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
SUPABASE_SECRET_KEY=your-supabase-secret-key

STRAVA_CLIENT_ID=your-strava-client-id
STRAVA_CLIENT_SECRET=your-strava-client-secret
STRAVA_WEBHOOK_VERIFY_TOKEN=a-random-string-you-choose

# Optional. Defaults to STRAVA_CLIENT_SECRET if omitted.
STRAVA_WEBHOOK_SIGNING_SECRET=your-strava-webhook-signing-secret
```

Never commit `.env.local`. It is already ignored.

For local Strava OAuth callbacks, set the Strava app's authorization callback domain to your current public domain when using ngrok, or to `localhost` for local-only OAuth testing.

---

## 3. Supabase Setup

Link the CLI to your Supabase project, then push the schema:

```bash
supabase login
supabase link --project-ref <ref>
supabase db push
```

Find `<ref>` in Supabase under **Settings -> General -> Reference ID**.

---

## 4. Seed Exercises

On first setup, seed the exercise taxonomy:

```bash
npm run seed:exercises
```

The seed script uses `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` from `.env.local`.

---

## 5. Run Dev Server

```bash
npm run dev
```

The app runs at `http://localhost:3000`.

---

## 6. Strava Webhook for Local Development

Strava webhooks require a public HTTPS callback. Start ngrok:

```bash
ngrok http 3000
```

Set `NEXT_PUBLIC_APP_URL` to the `https://` forwarding URL while testing Strava OAuth/webhooks locally, then restart the dev server.

Register a webhook subscription:

```bash
curl -X POST https://www.strava.com/api/v3/push_subscriptions \
  -F client_id=$STRAVA_CLIENT_ID \
  -F client_secret=$STRAVA_CLIENT_SECRET \
  -F callback_url=https://<your-ngrok-id>.ngrok.io/api/strava/webhook \
  -F verify_token=$STRAVA_WEBHOOK_VERIFY_TOKEN
```

Strava allows one webhook subscription per app. Delete the old subscription before re-registering if your ngrok URL changes.

---

## Useful Commands

```bash
npm run lint
npm run test
npm run test:coverage
npm run build
```

GitHub Actions runs lint, tests, a production build and the browser tests on every pull request and every push to `main`.

### Deploys

Vercel builds every push to `main`, but the live site only switches to it once the `check` and `browser` jobs pass. They are listed in the Vercel project under Settings, Build and Deployment, Deployment Checks. They match the job names in `.github/workflows/ci.yml`, so renaming a job means updating it there too.

If a migration is needed, run `supabase db push` before pushing the code that uses it.

### Browser Tests

These open the built app in Safari's and Chrome's engines against a local Supabase with made-up athletes. They need Docker and the [Supabase CLI](https://supabase.com/docs/guides/cli).

```bash
npx playwright install chromium-headless-shell webkit   # once
npm run e2e:db        # start the test database
npm run e2e
npm run e2e:db:stop   # stop it and delete its data
```

- The test database is defined in `e2e/supabase`, apart from the linked live project. The tests refuse any address that is not on this machine.
- It applies every migration when it starts. After adding one, stop it and start it again.
- `e2e/support/network.ts` sits between the browser and the app, so a test can slow the connection, cut it, or serve an app update.
