# AI Features

Axis uses Google's Gemini API for written summaries and a coach chat. Everything else, including training load, balance scores, adherence, PRs and zone suggestions, is rule-based and works without it (see [Smart Features](smart-features.md)).

AI is off until the user adds their own Gemini API key in Settings.

---

## What It Does

| Feature | Where | When it runs |
|---|---|---|
| Run summary | Activity detail | After a Strava run is imported, or on request |
| Workout summary | Activity detail | After a workout is saved, or on request. Skipped below 2 exercises or 6 sets |
| Weekly summary | Dashboard | On request |
| Coach chat | `/coach` | Each message sent |
| Weekly check-in | Push notification and `/coach` | Once a week, from the notification cron |

Summaries are stored in `ai_summaries`, one per subject, and reused until the user regenerates them.

---

## How It Works

**Numbers come from code, words from the model.** Comparisons, trends, zones and goal progress are computed in TypeScript first. Prompts contain the finished numbers, so the model describes results instead of working them out.

```text
Supabase rows -> src/lib/queries (compute) -> src/lib/gemini/prompts (format) -> src/lib/gemini/client.ts -> Gemini
```

- `src/lib/gemini/client.ts`: direct `fetch` calls, model name, tool calls, streaming.
- `src/lib/ai/generation.ts`: run, workout and weekly summaries, with caching.
- `src/lib/coach/shared.ts`: coach validation, limits, history and tools.

### Coach

- Each message sends the last 20 turns plus a system prompt with goals, zones, schedule, adherence and 90 days of training history.
- The coach has one tool, `create_goal`. It cannot delete or change anything.
- Replies stream from `POST /api/coach/stream`. A server action is the non-streaming fallback.
- Messages are limited to 2,000 characters.

### Weekly Check-in

The cron job claims the week in `notification_events` before calling Gemini, so repeated runs never write a second note. If the push fails, the next run resends the same note.

---

## Privacy

- Using a feature sends the training data in its prompt to Google: activities, sets, body weight, goals, zones and, for the coach, the conversation.
- How Google may use that data depends on the terms of the user's own Gemini plan. Free and paid plans differ.
- The key is stored as plain text in `profiles.gemini_api_key`, readable only by its owner through RLS and by the service role. It is never sent back to the browser or included in exports.
- Removing the key in Settings stops all AI calls. Existing summaries and chats stay.

---

## Limits

Each successful call is logged in `ai_usage_events`. Settings shows usage against the free-tier limits in `src/lib/gemini/usage.ts`: 15 requests and 250,000 tokens a minute, and 500 requests a day. The coach refuses new messages once a request limit is reached. Update those numbers together with `MODEL` in `client.ts`.
