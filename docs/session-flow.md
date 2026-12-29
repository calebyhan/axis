# Session Flow

Workout sessions are client-side until the user taps **End**. Drafts are persisted locally so a closed tab or accidental navigation does not lose logged sets.

---

## Lifecycle

```text
Open Log -> Start Workout Session
        ↓
Session starts with today's effective workout day type, if one exists
        ↓
Optionally pick a different workout type for this session only
        ↓
Choose exercise
  -> Recently used exercises first, then the ones that balance the week
  -> Search/filter with Fuse.js and the session type's muscle chips
        ↓
Log sets
  -> reps + weight, filled in from the suggestion
  -> optionally tap Easy, Good or Hard
  -> set edits/deletes update in-memory state
  -> mini heatmap updates from primary muscles
  -> balance nudges compare live sets with current-week movement, muscle coverage, and remaining planned strength sessions
        ↓
Add more exercises or return to existing logged exercises
        ↓
Tap End
  -> use the picked workout type, else infer it from worked muscles
  -> POST `/api/workouts`, which calls the `save_workout_session` RPC
  -> if Axis can't be reached within 12 seconds, queue the workout on this device
  -> clear matching IndexedDB draft
  -> show session summary
```

Closing a session with logged sets prompts the user to keep the draft, discard, or return to the workout.

---

## Active Session State

Current shared type:

```typescript
type SessionState = {
  startTime: Date
  timerStartedAt: Date | null
  elapsedSeconds: number
  dayType: DayType | null // scheduled type at session start
  dayTypeOverride?: DayType | null // picked for this session only
  restStartedAt?: number | null // set by each logged set, cleared by Skip
  isPast?: boolean // entered afterwards, so nothing counts up
  exercises: Array<{
    exerciseId: string
    name: string
    sets: Array<{ reps: number; weight: number; rpe?: number }> // rpe only in older drafts
    feel?: "easy" | "good" | "hard" | null
    movementPattern: MovementPattern
    primaryMuscles: MuscleGroup[]
    secondaryMuscles: MuscleGroup[]
  }>
}
```

`timerStartedAt` is the running timer anchor. `elapsedSeconds` is accumulated duration before the current running anchor. Closing with **Keep draft** freezes the timer by folding the current wall-clock delta into `elapsedSeconds` and setting `timerStartedAt` to `null`; resuming starts a new anchor. If the app closes unexpectedly, a draft with a non-null anchor can reconstruct elapsed time from wall clock on reopen.

`e1rm`, `muscleGroupCoverage`, and balance scores are derived at render/query time, not stored in session state.

---

## Draft Persistence

Drafts live in IndexedDB:

```text
database: axis
object store: session_drafts
key: session.startTime.toISOString()
```

Autosave runs shortly after edits, every 30 seconds while a session is open, and when the page is hidden. The timer fields are serialized into the same IndexedDB record as the sets, so each draft write updates the session atomically from the app's perspective. On app load, `SessionProvider` checks IndexedDB and surfaces a resume/discard prompt. A successful save clears only the draft matching that session start time.

If autosave fails twice, the UI shows an autosave warning. If the server refuses the final save, the captured session is written back to IndexedDB and the user can retry.

---

## Save Path

`POST /api/workouts` validates input before calling the RPC. It is a route rather than a server action so the client can time out a weak connection, and so a queued workout still sends after a deploy.

```sql
public.save_workout_session(
  p_start_time TIMESTAMPTZ,
  p_duration INT,
  p_day_type_id UUID,
  p_sets JSONB
)
```

The RPC repeats critical validation and writes the `activities` row plus all `session_sets` in one database function call. The start time identifies the session: a retry updates the first save instead of adding a second workout.

## Offline Queue

Finished workouts that cannot reach the server go to IndexedDB (database `axis_offline`, store `pending_workouts`), tagged with the account that logged them. `WorkoutSyncProvider` sends them oldest first when the app opens, returns to the foreground, comes back online, and every 30 seconds while something is waiting. iOS has no background sync, so nothing is sent while the app is closed.

- **Saved:** removed from the queue.
- **No connection, timeout, expired session or server error:** stays queued and is retried.
- **Refused as invalid (400):** stays queued with the reason shown, and waits for **Sync now** or **Delete** on the Log page.

The same database caches exercises, recently used exercises, day types and units, so a workout can be started without a connection.

## Rest Timer

Logging a set starts a rest countdown beside the session clock. Tapping it shows −15s, +15s and Skip. The length defaults to 2:00 and is remembered on the device. It is derived from `restStartedAt` and wall-clock time, so it stays correct while the phone is locked. The end of a rest vibrates where the browser supports it, which excludes iOS.

The screen stays on while the workout screen is open with a session running. It is allowed to sleep again after 20 minutes without a touch, on finishing, and on leaving the workout screen.

A workout type picked in the session is saved as-is. It never writes to `weekly_schedule` or `schedule_overrides`; the saved workout can still satisfy a matching planned slot elsewhere in the week, which adherence reports as swapped.

Without a pick, day type inference uses worked primary muscles:

- Compare worked muscles with strength day-type `muscle_focus`.
- Pick the best overlap.
- Use the inferred day type when overlap is at least 30%; otherwise keep the scheduled day type.

---

## Past Workouts

**Log past workout** on the Log page asks for a date, start time and duration, then opens the same workout screen with `isPast` set. No timer or rest countdown runs. "Last time" and the suggestion only look at sessions before that date, and weekly balance is hidden when the date is in an earlier week. It is not offered while another workout is unfinished.

The start time identifies a workout when saving, and the inputs stop at minutes, so seconds and milliseconds come from the clock. Otherwise a second workout at the same minute would replace the first.

Adherence needs no update afterwards: `planned_slots` only stores the plan, and completion is worked out from activities on every read.

---

## Last Time Strip and History

Picking an exercise shows a strip above the inputs: the matching set from last time, the best estimated 1RM, the suggested set with its reason, and a note when the lift has stalled ([rules](smart-features.md#stalled-lifts)). **History** opens a sheet with the trend chart and earlier sessions. It never opens by itself.

`useExerciseHistory` loads the latest 100 sessions through `activities`, so sessions are never cut in half and backdated ones are in the right place. Sets saved together share a `created_at`, so they are ordered by `set_number`.

The inputs start with the suggested set, then follow the last set logged in this session. History can arrive after typing has started, so it only fills fields that have not been touched.

The rules for the suggestion are in [Smart Features](smart-features.md#next-set).

## Easy / Good / Hard

After the first set of an exercise, one optional question asks how it felt. The answer is saved as `feel` on each of its sets. `rpe` is still filled in for training load and stall detection: Easy 6, Good 7, Hard 9, and 7 when skipped. Drafts and queued workouts from before this keep the RPE they have, which counts toward training load but not stall detection.
