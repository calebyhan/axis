# Screen Specifications

Main authenticated routes are Dashboard, Activity, Log, Stats, Coach, and Settings.

---

## Dashboard

Weekly overview for the signed-in user.

- **Deload notice:** shown at the top only while a deload is due, with the reasons and a target load.
- **Weekly stats summary:** run distance, workout count, lifted volume, and body-weight delta.
- **Weekly adherence:** current week plan completion from `planned_slots`/adherence logic.
- **Weekly summary:** AI-written recap, generated on request. Needs a Gemini key.
- **Calendar streak:** current-month calendar with active-day intensity and streak count. Planned rest/skip days can satisfy the calendar where appropriate.
- **Planned sessions:** workout/cardio checklist from `weekly_schedule` plus `schedule_overrides`. Tapping a pill opens an override modal for that date/slot.
- **Weekly muscle coverage:** front/back heatmap for primary muscles trained this week.
- **Body weight sparkline:** last 30 days with rolling context.

---

## Activity

Chronological feed of Strava runs/rides, manual runs, and workouts.

**Filters:** All / Runs / Workouts

### Run/Ride Cards

- Route thumbnail when `summary_polyline` exists.
- Distance, duration, pace/speed context, heart rate, suffer score, elevation/cadence where available.
- Detail view shows a drawing of the route. Tapping it opens the full map (Leaflet with [OpenFreeMap](https://openfreemap.org) dark vector tiles, no API key; keep the credit visible), and the map code loads only then.
- Detail view also includes splits, best efforts, HR/stream charts, and zone overlays when available.

### Workout Cards

- Muscle heatmap thumbnail from `session_sets -> exercises.primary_muscles`.
- Duration, total volume, and exercise count.
- Detail view shows each exercise's sets, reps, weight and how it felt, links to the exercise's page, and supports editing sets.
- Workouts can receive linked Strava biometric fields through webhook auto-linking or pending-link resolution.

### Manual Runs

- The pencil on the detail view edits date, distance, duration, effort and notes. Strava runs cannot be edited.

### Pending Strava Links

When one Strava activity could match multiple workouts, Activity surfaces a resolution panel. The user can link it to one candidate or dismiss it.

---

## Log

Primary manual input surface.

- **Today's plan:** workout/cardio slots for the current date, after overrides.
- **Waiting to sync:** finished workouts that have not reached the server yet, with a manual retry.
- **Resume draft:** appears when an active or saved workout draft exists.
- **Start Workout Session:** opens the full session flow.
- **Log past workout:** enters a forgotten workout on its own date, without a timer. Hidden while a workout is unfinished.
- **Log Run:** imports recent Strava activities or saves a manual run, now or on an earlier date.
- **Log Body Weight:** upserts one body-weight value per date.
- **Strava import preview:** shows the newest unimported supported Strava activity from the last 90 days.
- **Recent context:** most recent workout, run, and weigh-in.

---

## Stats

Time filter: Week / Month / Year / All.

### Overview Tab

- Landing summary with training status, adherence, active days, range KPIs, and prior-period deltas.
- Workload section: daily table for Week, grouped training-load chart for longer ranges.
- Status section for a due deload, stalled lifts, and notable plan, strength, running, balance, load, PR, and body-weight changes.
- Training-area rows for Strength, Running, Body, and Load & Plan, each with compact trend context.
- Range leaders for top exercise, strongest volume period, longest run, and latest PR.

### Workout Tab

- Session count, total sets, total volume.
- Muscle coverage heatmap for the selected range.
- Weekly volume chart.
- Stalled lifts, when there are any.
- Top exercises by lifted volume. These and stalled lifts link to the exercise's page.

### Exercise Page

`/stats/exercise/[id]`, also linked from workouts and Muscle lookup. Best e1RM (or most reps without weight), trend chart, stall note, and every session with links to the workouts.

### Running Tab

- Total distance, run count, best pace, average HR.
- Personal records from Strava best efforts.
- Distance, pace, suffer score, and heart-rate trend charts.

### Body Tab

- Current weight, range change, min/max.
- Body-weight chart with 7-day rolling average.
- Trend classification from linear regression.
- Recent weigh-in list.

### Load Tab

- CTL, ATL, and TSB cards.
- Fitness/fatigue chart, form chart, and daily training-load bar chart.
- TSB labels: Fresh, Neutral, Fatigued, Overreaching.

### Plan Tab

- Adherence, completed, missed, and skipped totals.
- Historical calendar for the All range.
- Weekly plan follow-through chart.
- Suggested load for the week (add a little, hold, or deload) with the reason.
- Current-week slot table with completed/swapped/missed/pending/skipped states.

---

## Coach

- **Goals:** create, complete, abandon or delete goals with an optional metric, target and date.
- **Chat:** conversations with the AI coach, which can also create goals when asked. Needs a Gemini key.
- **Weekly check-in:** the coach's weekly note, kept in its own conversation.

See [AI Features](ai-features.md).

---

## Settings

`SettingsClient.tsx` holds the layout and the state sections share. Each section is its own file in `src/components/settings/`.

- **Weekly schedule:** Sunday-first display with separate Workout and Cardio selectors. Stored with ISO `day_of_week` values.
- **Schedule summary:** strength days, cardio days, active days, full rest days, and weekly muscle-focus heatmap.
- **Heart rate and Pace:** zone method, draggable zone dividers and suggestions.
- **Profile:** display name override.
- **Preferences:** units and accent color.
- **Notifications:** opt-in push subscription, today plan reminder, pending Strava links, plan nudge, weekly review, and coach check-in timing.
- **Strava:** connect/disconnect state.
- **AI summaries:** Gemini key and usage against the free-tier limits.
- **Data & Storage:** JSON/CSV export and import (training data, goals, and coach chats), offline-cache clearing, and recent problems (saved crash reports, to copy or clear).
- **API access:** create and revoke read-only access tokens.
- **Account:** sign out.
