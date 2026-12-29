# Smart Features

Everything on this page is rule-based TypeScript and SQL and works without AI. Optional Gemini summaries and the coach chat are covered in [AI Features](ai-features.md).

---

## Implemented

### Workout Context

- Today's effective workout day type is loaded from `weekly_schedule` plus `schedule_overrides`.
- Exercise search defaults to the scheduled strength day type's `muscle_focus` when available.
- Exercise search uses Fuse.js over exercise name/category after muscle filtering.

### Next Set

`src/lib/next-set.ts` suggests a weight and reps for an exercise. The first rule that matches wins:

| Situation | Suggestion |
|---|---|
| No history | Nothing |
| 4 to 8 weeks since last time | About 10% lighter |
| Over 8 weeks since last time | About 20% lighter |
| Last session lighter than the one before, for the first time, and not because it was suggested | The earlier weight |
| Missed twice in a row at this weight | One step down |
| Tapped Hard, or missed | Same weight |
| Hit, and tapped Easy | One step up |
| Hit, on the way back from a break | One step up, no further than the old weight |
| Hit twice in a row at this weight, neither Hard | One step up |
| Otherwise | Same weight |

- **Working weight:** the heaviest in a session. Lighter sets are ignored.
- **Usual reps:** the middle value of the first working set over the last 8 sessions. Reaching it is a **hit**.
- **Step:** the exercise's most common increase once used at least twice, otherwise 5 lb or 2.5 kg.
- Exercises without weight go up and down in reps instead.
- RPE is not used, because most of it was entered out of habit.

### Estimated 1RM Trend

`src/lib/e1rm-trend.ts` draws one dot per session, from the best set at the working weight, spaced by date. The line averages the best 3 of the last 5 sessions, so one or two bad days do not move it. It needs 3 sessions, and starts over after 4 weeks off.

"Best e1RM" and personal records count every set, including drop sets.

### Session Coverage

The live session mini heatmap counts primary-muscle sets in the current in-memory session.

### Smart Strength Guidance

Axis computes balance from set counts, exercise `movement_pattern`, primary muscles, and secondary muscles. Movement patterns are used first; relevant isolation exercises with `movement_pattern = 'other'` can still count through their muscle assignments, so work like leg curls, lateral raises, and rear-delt fly is not invisible to balance guidance.

Live session guidance combines saved current-week work with the active unsaved session, then checks remaining planned strength sessions before showing compact nudges. Future plans are projected from `day_types.muscle_focus`, so a planned Pull or Legs day can suppress a current gap warning even before those sets are logged.

Balance uses target ranges rather than assuming every pair should be 50/50:

- Push/pull allows pull volume to run slightly ahead of push volume.
- Horizontal push/pull allows equal or pull-biased work.
- Quads/posterior chain counts hip hinges plus direct hamstring, glute, and lower-back isolation.
- Vertical push/pull uses a broader target range than horizontal work.
- Elbow flexion/extension uses a broad direct-arm range and is weighted below compound movement axes.
- Upper/lower is a coverage nudge, not part of the headline score.
- Front/rear delt emphasis allows rear-delt work to run ahead more than front-delt work.

The same scoring engine powers post-session summaries, weekly dashboard context, and workout stats. Exercise search can prioritize movements or muscles that match the current low side when the rest of the plan does not already cover it.

### Weekly Muscle Coverage

Dashboard and Stats summarize primary-muscle coverage from saved `session_sets`.

### Plan Adherence

Adherence is computed from effective planned slots and logged activities:

- `completed`: matched on planned date.
- `swapped`: matched in the same week on a different date.
- `missed`: unmatched past slot.
- `pending`: unmatched current/future slot.
- `skipped`: intentional skip override.

### Training Load

Stats Load computes:

- Daily TL = run TL + normalized strength TL.
- Run TL is duration-based and uses the user's active heart-rate zones when average heart rate is available, or manual perceived effort for manual runs. Strava subscriber-only `suffer_score` does not drive Strava run load.
- ATL = 7-day exponential weighted average.
- CTL = 42-day exponential weighted average.
- TSB = CTL - ATL.
- TSB labels: Fresh, Neutral, Fatigued, Overreaching.

### Stalled Lifts

`src/lib/lift-progress.ts` flags a lift that has gone at least 4 sessions and 21 days without improving by 0.5%.

- Each session is scored by its best set: `weight * (1 + (reps + 10 - rpe) / 30)`. This counts reps left in reserve, so the same set at a lower RPE is progress. RPE comes from Easy, Good or Hard (6, 7, 9), and is 7 without an answer. RPE typed in per set, before that question existed, is ignored.
- Only the last 120 days count. After a break of more than 28 days, only the sessions since the break count.
- Lifts not trained in the last 21 days and lifts logged without weight are ignored.
- A lift is "slipping" when its last two sessions are both more than 5% below its best, otherwise "level".

Stalled lifts appear on the Stats Overview and Workout tabs, on the exercise's page, and on the exercise while logging.

### Deload Detection

`src/lib/deload.ts` recommends an easier week when any of these is true:

- **Load spike:** the last 7 days averaged more than 1.5 times the last 28, and were more than 1.2 times a typical (median) week.
- **Deep fatigue:** TSB is below -20.
- **Long block:** at least 6 full weeks since an easier one, plus either 2 stalled lifts or TSB below -10. An easier week is one at 70% of the usual load or less.

It needs 28 days of history. TSB is ignored for the first 84 days because fitness starts from zero and has not settled.

It appears on Stats (Overview and Plan) and, only while a deload is due, at the top of the Dashboard. Both use `src/lib/queries/training-advice.ts`, so they always agree.

### Suggested Weekly Load

The Plan tab suggests a load based on the average of the last 4 full weeks:

- **Deload (60%):** a deload is recommended.
- **Hold (100%):** TSB is below -10, or the last 7 days averaged more than 1.3 times the last 28.
- **Add a little (105%):** otherwise.

### Running Zones

Heart-rate zones are method-based:

- `custom`: user-edited zone dividers.
- `strava`: live or cached Strava athlete zones, falling back to max-HR zones when unavailable.
- `max_hr`: simple 60/70/80/90% dividers from `profiles.max_heart_rate`.

The only HR zone suggestion is a transparent max-HR update: if recent activity max HR exceeds the stored max HR by more than two bpm, Settings can suggest updating `profiles.max_heart_rate`. The suggested card shows the current dividers, suggested dividers, and each changed boundary before the user accepts it.

Pace zones are still user-controlled with optional suggestions:

- Pace suggestions use stored Strava best efforts plus a small sample of recent Strava streams when available to estimate threshold pace.
- Suggestions can be accepted into `profiles.pace_zones` or ignored until the generated suggestion hash changes.

### Running PRs

Strava `best_efforts` with `pr_rank = 1` are surfaced in the Running stats tab and link back to the activity detail page.

### Body Weight Trend

The Body stats tab classifies weight trend with linear regression over stored kilograms:

- `> +0.2 kg/week` -> gaining.
- `< -0.2 kg/week` -> losing.
- otherwise -> maintaining.

### Strava Workout Biometrics

Unsupported Strava activity types can enrich a workout if they overlap by time. One clear candidate is auto-linked; multiple candidates create a pending link for user resolution.

### Push Notifications

Opt-in Web Push notifications cover:

- Today's remaining planned workout/cardio slots.
- Pending Strava workout-link resolution after webhook processing.
- Same-day planned slots still pending at the user's configured nudge time.
- Weekly review of the previous seven days.

---

## Planned / Not Yet Implemented

These ideas are referenced by product direction but are not current behavior:

- User-configurable volume ceilings.
- Template-based set completion rate.
- Distance-threshold and suffer-score-median plan matching.
- User-configurable strength-balance target ranges.

---

## Core Formulas

### e1RM

```text
weight * (1 + reps / 30)
```

### Strength Training Load

```text
min(200, SUM(reps * weight * rpe) / 1000)
```

### Run Training Load

```text
min(200, duration_minutes * intensity_multiplier)
```

### ATL / CTL / TSB

```text
ATL = previousATL * (1 - 1/7)  + dailyTL * (1/7)
CTL = previousCTL * (1 - 1/42) + dailyTL * (1/42)
TSB = CTL - ATL
```

See [Database — Derived Data](database.md#derived-data) for details.
