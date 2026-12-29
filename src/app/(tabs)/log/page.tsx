"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useHydrated } from "@/hooks/useHydrated";
import { formatRelativeCalendarDate } from "@/lib/dates";
import { readStoredUnits, storeUnits } from "@/lib/offline/workout-reference";
import { getTodayPlannedSlots, localDateStr, toISODayOfWeek, type PlannedSlot } from "@/lib/planner";
import { effectiveSessionDayType } from "@/lib/session-day-type";
import { formatSessionTimer } from "@/lib/session-timer";
import { distanceUnit, formatDistance, formatWeight, weightUnit } from "@/lib/units";
import { PendingWorkoutsCard } from "@/components/log/PendingWorkoutsCard";
import { Sheet, SheetBody } from "@/components/ui/Sheet";
import { useSession } from "@/context/SessionContext";
import { useWorkoutSync } from "@/context/WorkoutSyncContext";
import { useSessionElapsedSeconds } from "@/hooks/useSessionElapsedSeconds";
import type { Activity, DailyCheckin, DayType, ScheduleOverride, SessionState, Units, WeeklyScheduleRow } from "@/types";

type Panel = null | "session" | "past-workout" | "run" | "weight";
type Relation<T> = T | T[] | null | undefined;
type RecentActivity = Pick<Activity, "id" | "type" | "day_type_id" | "start_time" | "duration" | "distance" | "name" | "source">;
type RecentWeight = Pick<DailyCheckin, "date" | "body_weight">;

type LogOverview = {
  loading: boolean;
  units: Units;
  todaySlots: PlannedSlot[];
  dayTypeNames: Record<string, string>;
  recentWorkout: RecentActivity | null;
  recentRun: RecentActivity | null;
  recentWeight: RecentWeight | null;
};

type StravaActivity = {
  id: number;
  name: string;
  sport_type: string;
  start_date: string;
  moving_time: number;
  distance: number;
};

type StravaPreviewState = {
  loading: boolean;
  connected: boolean;
  activities: StravaActivity[];
  importing: number | null;
  error: string | null;
};

const PanelLoading = () => (
  <div className="py-8 text-center text-sm text-muted">Loading…</div>
);

function firstRelation<T>(value: Relation<T>): T | undefined {
  if (Array.isArray(value)) return value[0];
  return value ?? undefined;
}

function normalizeScheduleRows(rows: unknown): WeeklyScheduleRow[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    const raw = row as WeeklyScheduleRow & {
      day_type?: Relation<DayType>;
      cardio_day_type?: Relation<DayType>;
    };
    return {
      ...raw,
      day_type: firstRelation(raw.day_type),
      cardio_day_type: firstRelation(raw.cardio_day_type),
    };
  });
}

function formatDuration(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatRelativeDate(value: string | Date): string {
  return formatRelativeCalendarDate(value, new Date(), { weekday: "long" });
}

function isRestPlan(dayType: DayType | null | undefined): boolean {
  return !dayType || dayType.name.toLowerCase() === "rest";
}

function slotLabel(slot: PlannedSlot | undefined): string {
  if (!slot) return "Not scheduled";
  if (!slot.effective) return "Skipped";
  return slot.effective.name;
}

function activityTitle(activity: RecentActivity | null, dayTypeNames: Record<string, string>): string {
  if (!activity) return "No activity yet";
  if (activity.type === "workout") return activity.day_type_id ? (dayTypeNames[activity.day_type_id] ?? "Workout") : "Workout";
  if (activity.name) return activity.name;
  return activity.type === "manual_run" ? "Manual run" : "Run";
}

function runMeta(activity: RecentActivity, units: Units): string {
  const parts = [formatRelativeDate(activity.start_time)];
  if (activity.distance) {
    parts.push(`${formatDistance(activity.distance / 1000, units)} ${distanceUnit(units)}`);
  }
  parts.push(formatDuration(activity.duration));
  return parts.join(", ");
}

function sessionCounts(session: SessionState): { exercises: number; sets: number } {
  const loggedExercises = session.exercises.filter((exercise) => exercise.sets.length > 0);
  return {
    exercises: loggedExercises.length,
    sets: loggedExercises.reduce((total, exercise) => total + exercise.sets.length, 0),
  };
}

const ROW_ICONS = {
  pastWorkout: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 8v4l3 2",
  run: "M22 12h-4l-3 9L9 3l-3 9H2",
  weight: "M5 20h14a1 1 0 0 0 1-1.1L18.6 8H5.4L4 18.9A1 1 0 0 0 5 20ZM12 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  lookup: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4",
} as const;

const ACTION_ROW_CLASS = "row-hover flex w-full items-center gap-4 px-5 py-4 text-left";

function ActionRowContent({ icon, title, description }: { icon: keyof typeof ROW_ICONS; title: string; description: string }) {
  return (
    <>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="size-5 shrink-0 text-accent">
        <path d={ROW_ICONS[icon]} />
      </svg>
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] font-semibold">{title}</span>
        <span className="block text-[0.8125rem] text-muted">{description}</span>
      </span>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 text-faint">
        <path d="M9 18l6-6-6-6" />
      </svg>
    </>
  );
}

function ResumeDraftCard({
  session,
  active,
  onResume,
}: {
  session: SessionState;
  active: boolean;
  onResume: () => void;
}) {
  const counts = sessionCounts(session);
  const elapsedSeconds = useSessionElapsedSeconds(session);
  const loggedExercises = session.exercises.filter((exercise) => exercise.sets.length > 0);
  const latestExercise = loggedExercises[loggedExercises.length - 1]?.name ?? "No sets logged yet";
  const detail = [
    effectiveSessionDayType(session)?.name ?? "Workout",
    `${counts.exercises} exercise${counts.exercises === 1 ? "" : "s"}`,
    formatRelativeDate(session.startTime),
  ].join(", ");

  return (
    <section className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h2 className="section-title">{active ? "Workout in progress" : "Unfinished workout"}</h2>
        <div className="mt-2 flex items-baseline gap-3">
          <time dateTime={`PT${elapsedSeconds}S`} className="figure text-[2rem]" aria-label={`Elapsed ${formatSessionTimer(elapsedSeconds)}`}>
            {formatSessionTimer(elapsedSeconds)}
          </time>
          <span className="min-w-0 truncate text-sm text-soft">
            {latestExercise}, {counts.sets} set{counts.sets === 1 ? "" : "s"}
          </span>
        </div>
        <div className="mt-1 truncate text-[0.8125rem] text-muted">{detail}</div>
      </div>
      <button type="button" onClick={onResume} className="btn btn-primary shrink-0">
        {active ? "Continue" : "Resume"}
      </button>
    </section>
  );
}

function isToday(value: string | Date): boolean {
  const d = new Date(value);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

function TodayPlanCard({
  loading,
  slots,
  recentWorkout,
  recentRun,
  onStartWorkout,
  onLogRun,
  className = "",
}: {
  loading: boolean;
  slots: PlannedSlot[];
  recentWorkout: RecentActivity | null;
  recentRun: RecentActivity | null;
  onStartWorkout: () => void;
  onLogRun: () => void;
  className?: string;
}) {
  const hydrated = useHydrated();
  const workoutSlot = slots.find((slot) => slot.kind === "workout");
  const cardioSlot = slots.find((slot) => slot.kind === "cardio");
  const doneWorkoutToday = recentWorkout !== null && isToday(recentWorkout.start_time);
  const doneRunToday = recentRun !== null && isToday(recentRun.start_time);
  const workoutPlanned = Boolean(workoutSlot?.effective) && !isRestPlan(workoutSlot?.effective) && !doneWorkoutToday;
  const cardioPlanned = Boolean(cardioSlot?.effective) && !isRestPlan(cardioSlot?.effective) && !doneRunToday;

  return (
    <section className={`card flex flex-col p-5 ${className}`} aria-labelledby="today-title">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="today-title" className="section-title">Today</h2>
        <span className="text-sm text-muted">
          {hydrated && new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}
        </span>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-4">
        <PlanSlot label="Workout" value={loading ? "…" : slotLabel(workoutSlot)} active={workoutPlanned} done={doneWorkoutToday} />
        <PlanSlot label="Cardio" value={loading ? "…" : slotLabel(cardioSlot)} active={cardioPlanned} done={doneRunToday} />
      </dl>

      <div className="mt-6 flex flex-col gap-2 sm:flex-row lg:mt-auto lg:pt-6">
        <button type="button" onClick={onStartWorkout} className={`btn flex-1 ${cardioPlanned && !workoutPlanned ? "" : "btn-primary"}`}>
          {workoutPlanned ? `Start ${workoutSlot!.effective!.name} workout` : "Start workout"}
        </button>
        {cardioPlanned && (
          <button type="button" onClick={onLogRun} className={`btn flex-1 ${workoutPlanned ? "" : "btn-primary"}`}>
            Log {cardioSlot!.effective!.name.toLowerCase()} run
          </button>
        )}
      </div>
    </section>
  );
}

function PlanSlot({ label, value, active, done }: { label: string; value: string; active: boolean; done: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.8125rem] text-muted">{label}</dt>
      <dd className={`mt-0.5 truncate text-[1.375rem] font-semibold leading-tight tracking-tight ${active || done ? "text-white" : "text-faint"}`}>{value}</dd>
      {done && <dd className="mt-0.5 text-[0.8125rem] text-good">Done today</dd>}
    </div>
  );
}

function StravaImportPreview({
  state,
  units,
  onImport,
  className = "",
}: {
  state: StravaPreviewState;
  units: Units;
  onImport: (id: number) => void;
  className?: string;
}) {
  const activity = state.activities[0];

  return (
    <section className={`card flex flex-col gap-3 p-5 ${className}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="section-title">Strava import</h2>
        {state.activities.length > 1 && (
          <div className="text-xs text-muted">+{state.activities.length - 1} more</div>
        )}
      </div>

      {state.loading && <div className="text-sm text-muted">Checking for new runs…</div>}

      {!state.loading && state.error && <div className="text-sm text-bad">{state.error}</div>}

      {!state.loading && !state.error && !state.connected && (
        <div className="flex flex-col gap-3">
          <div className="text-sm text-muted">Connect Strava to import recent runs.</div>
          <Link href="/api/strava/connect" className="btn">
            Connect Strava
          </Link>
        </div>
      )}

      {!state.loading && !state.error && state.connected && !activity && (
        <div className="text-sm text-muted">No new Strava runs to import.</div>
      )}

      {!state.loading && !state.error && activity && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{activity.name}</div>
            <div className="mt-1 text-xs text-muted">
              {formatRelativeDate(activity.start_date)}, {formatDistance(activity.distance / 1000, units)}{" "}
              {distanceUnit(units)}, {formatDuration(activity.moving_time)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onImport(activity.id)}
            disabled={state.importing === activity.id}
            className="btn btn-sm shrink-0"
          >
            {state.importing === activity.id ? "Importing…" : "Import"}
          </button>
        </div>
      )}
    </section>
  );
}

function RecentItem({
  label,
  title,
  meta,
  onClick,
}: {
  label: string;
  title: string;
  meta: string;
  onClick?: () => void;
}) {
  const className = "flex items-center justify-between gap-4 px-5 py-3";
  const content = (
    <>
      <div className="min-w-0">
        <div className="text-[0.8125rem] text-muted">{label}</div>
        <div className="truncate text-[0.9375rem] font-medium">{title}</div>
      </div>
      <div className="shrink-0 text-right text-[0.8125rem] text-muted">{meta}</div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${className} row-hover w-full text-left`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={className}>
      {content}
    </div>
  );
}

function RecentActivityContext({
  loading,
  units,
  dayTypeNames,
  workout,
  run,
  weight,
  onEditWeight,
  className = "",
}: {
  loading: boolean;
  units: Units;
  dayTypeNames: Record<string, string>;
  workout: RecentActivity | null;
  run: RecentActivity | null;
  weight: RecentWeight | null;
  onEditWeight: (date: string) => void;
  className?: string;
}) {
  return (
    <section className={`card overflow-hidden ${className}`}>
      <h2 className="section-title px-5 pb-1 pt-5">Last logged</h2>
      {loading ? (
        <div className="px-5 pb-5 text-sm text-muted">Loading…</div>
      ) : (
        <div className="divide-y divide-line pb-1">
          <RecentItem
            label="Workout"
            title={activityTitle(workout, dayTypeNames)}
            meta={workout ? `${formatRelativeDate(workout.start_time)}, ${formatDuration(workout.duration)}` : "—"}
          />
          <RecentItem
            label="Run"
            title={activityTitle(run, dayTypeNames)}
            meta={run ? runMeta(run, units) : "—"}
          />
          <RecentItem
            label="Weight"
            title={weight ? `${formatWeight(weight.body_weight, units)} ${weightUnit(units)}` : "No weigh-in yet"}
            meta={weight ? formatRelativeDate(weight.date) : "—"}
            onClick={weight ? () => onEditWeight(weight.date) : undefined}
          />
        </div>
      )}
    </section>
  );
}

const LogRunPanel = dynamic(
  () => import("@/components/log/LogRunPanel").then((module) => module.LogRunPanel),
  { ssr: false, loading: PanelLoading }
);
const LogWeightForm = dynamic(
  () => import("@/components/log/LogWeightForm").then((module) => module.LogWeightForm),
  { ssr: false, loading: PanelLoading }
);
const PastWorkoutForm = dynamic(
  () => import("@/components/log/PastWorkoutForm").then((module) => module.PastWorkoutForm),
  { ssr: false, loading: PanelLoading }
);
const importSessionFlow = () => import("@/components/session/SessionFlow").then((module) => module.SessionFlow);
const SessionFlow = dynamic(
  importSessionFlow,
  { ssr: false, loading: PanelLoading }
);

export default function LogPage() {
  const { refresh } = useRouter();
  const { session, isActive, hasDraft, draft, resumeDraft, startPastSession } = useSession();
  const { lastSyncedAt } = useWorkoutSync();
  const [panel, setPanel] = useState<Panel>(null);
  const [weightInitialDate, setWeightInitialDate] = useState(() => localDateStr(new Date()));
  const [saved, setSaved] = useState<string | null>(null);
  const [overview, setOverview] = useState<LogOverview>({
    loading: true,
    units: "imperial",
    todaySlots: [],
    dayTypeNames: {},
    recentWorkout: null,
    recentRun: null,
    recentWeight: null,
  });
  const [stravaPreview, setStravaPreview] = useState<StravaPreviewState>({
    loading: true,
    connected: true,
    activities: [],
    importing: null,
    error: null,
  });

  const loadLogContext = useCallback(async () => {
    const supabase = createClient();
    const today = new Date();
    const todayStr = localDateStr(today);
    const isoDay = toISODayOfWeek(today);

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      // Usually just offline. Keep the last known units so weights aren't entered in the wrong one.
      const units = await readStoredUnits();
      setOverview((prev) => ({ ...prev, loading: false, units: units ?? prev.units }));
      return;
    }

    const [profileRes, dayTypesRes, scheduleRes, overridesRes, workoutRes, runRes, weightRes] = await Promise.all([
      supabase.from("profiles").select("units").eq("id", user.id).single(),
      supabase.from("day_types").select("id, name, category, muscle_focus"),
      supabase
        .from("weekly_schedule")
        .select("id, day_of_week, day_type_id, cardio_day_type_id, active, day_type:day_types!weekly_schedule_day_type_id_fkey(id, name, category, muscle_focus), cardio_day_type:day_types!weekly_schedule_cardio_day_type_id_fkey(id, name, category, muscle_focus)")
        .eq("user_id", user.id)
        .eq("day_of_week", isoDay)
        .eq("active", true),
      supabase.from("schedule_overrides").select("*").eq("user_id", user.id).eq("date", todayStr),
      supabase
        .from("activities")
        .select("id, type, day_type_id, start_time, duration, distance, name, source")
        .eq("user_id", user.id)
        .eq("type", "workout")
        .order("start_time", { ascending: false })
        .limit(1),
      supabase
        .from("activities")
        .select("id, type, day_type_id, start_time, duration, distance, name, source")
        .eq("user_id", user.id)
        .in("type", ["run", "manual_run"])
        .order("start_time", { ascending: false })
        .limit(1),
      supabase
        .from("daily_checkins")
        .select("date, body_weight")
        .eq("user_id", user.id)
        .not("body_weight", "is", null)
        .order("date", { ascending: false })
        .limit(1),
    ]);

    if (profileRes.data?.units) void storeUnits(profileRes.data.units as Units);

    const dayTypes = (dayTypesRes.data ?? []) as DayType[];
    const dayTypeMap = new Map(dayTypes.map((dayType) => [dayType.id, dayType]));
    const todaySlots = getTodayPlannedSlots(
      normalizeScheduleRows(scheduleRes.data),
      (overridesRes.data ?? []) as ScheduleOverride[],
      dayTypeMap,
      today
    );

    setOverview({
      loading: false,
      units: ((profileRes.data?.units ?? "imperial") as Units),
      todaySlots,
      dayTypeNames: Object.fromEntries(dayTypes.map((dayType) => [dayType.id, dayType.name])),
      recentWorkout: ((workoutRes.data ?? [])[0] ?? null) as RecentActivity | null,
      recentRun: ((runRes.data ?? [])[0] ?? null) as RecentActivity | null,
      recentWeight: ((weightRes.data ?? [])[0] ?? null) as RecentWeight | null,
    });
  }, []);

  const loadStravaPreview = useCallback(async () => {
    try {
      const response = await fetch("/api/strava/sync");
      if (!response.ok) throw new Error("Strava preview failed");
      const data = await response.json() as { connected?: boolean; activities?: StravaActivity[] };
      const activities = (data.activities ?? []).sort(
        (a, b) => new Date(b.start_date).getTime() - new Date(a.start_date).getTime()
      );
      setStravaPreview({
        loading: false,
        connected: data.connected !== false,
        activities,
        importing: null,
        error: null,
      });
    } catch {
      setStravaPreview({
        loading: false,
        connected: true,
        activities: [],
        importing: null,
        error: "Could not check Strava right now.",
      });
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadLogContext();
      void loadStravaPreview();
      // Fetch the workout screen now, so the service worker has it if the gym has no signal.
      importSessionFlow().catch(() => {});
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadLogContext, loadStravaPreview]);

  function showSaved(msg: string) {
    setSaved(msg);
    setTimeout(() => setSaved(null), 3000);
  }

  function onSaved(msg: string) {
    showSaved(msg);
    setPanel(null);
    refresh();
    void loadLogContext();
    void loadStravaPreview();
  }

  function onWorkoutComplete({ queued }: { queued: boolean }) {
    // A queued workout changed nothing on the server, and refreshing offline would reload the page.
    if (queued) setPanel(null);
    else onSaved("Workout saved");
  }

  useEffect(() => {
    if (lastSyncedAt === null) return;
    const timer = window.setTimeout(() => {
      showSaved("Workout synced");
      void loadLogContext();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [lastSyncedAt, loadLogContext]);

  function openWeightPanel(date = localDateStr(new Date())) {
    setWeightInitialDate(date);
    setPanel("weight");
  }

  async function handleStravaImport(activityId: number) {
    if (stravaPreview.importing) return;
    setStravaPreview((prev) => ({ ...prev, importing: activityId, error: null }));
    const response = await fetch("/api/strava/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activityId }),
    });

    if (!response.ok) {
      setStravaPreview((prev) => ({ ...prev, importing: null, error: "Could not import this run." }));
      return;
    }

    setStravaPreview((prev) => ({
      ...prev,
      importing: null,
      activities: prev.activities.filter((activity) => activity.id !== activityId),
    }));
    onSaved("Run imported");
  }

  const resumableSession = isActive ? session : hasDraft ? draft : null;

  return (
    <div className="page-shell">
      <div className="page-header">
        <div>
          <h1 className="page-title">Log</h1>
        </div>
      </div>

      {saved && (
        <div role="status" className="mb-4 rounded-xl bg-good-fill px-4 py-3 text-sm text-good">
          {saved}
        </div>
      )}

      <div className="flex flex-col gap-4">
        {resumableSession && (
          <ResumeDraftCard
            session={resumableSession}
            active={isActive}
            onResume={() => {
              if (!isActive) resumeDraft();
              setPanel("session");
            }}
          />
        )}

        <PendingWorkoutsCard />

        <div className="mobile-landscape-stack grid gap-4 lg:grid-cols-2">
          <TodayPlanCard
            loading={overview.loading}
            slots={overview.todaySlots}
            recentWorkout={overview.recentWorkout}
            recentRun={overview.recentRun}
            onStartWorkout={() => setPanel("session")}
            onLogRun={() => setPanel("run")}
          />

          <div className="card divide-y divide-line overflow-hidden">
            {/* One workout at a time: starting this would replace the unfinished one. */}
            {!resumableSession && (
              <button type="button" onClick={() => setPanel("past-workout")} className={ACTION_ROW_CLASS}>
                <ActionRowContent icon="pastWorkout" title="Log past workout" description="Enter one you forgot, without the timer" />
              </button>
            )}
            <button type="button" onClick={() => setPanel("run")} className={ACTION_ROW_CLASS}>
              <ActionRowContent icon="run" title="Log run" description="Import from Strava or enter it by hand" />
            </button>
            <button type="button" onClick={() => openWeightPanel()} className={ACTION_ROW_CLASS}>
              <ActionRowContent icon="weight" title="Log body weight" description="Add, backdate or change a weigh-in" />
            </button>
            <Link href="/log/muscles" className={ACTION_ROW_CLASS}>
              <ActionRowContent icon="lookup" title="Muscle lookup" description="See what an exercise trains and your history" />
            </Link>
          </div>

          <RecentActivityContext
            loading={overview.loading}
            units={overview.units}
            dayTypeNames={overview.dayTypeNames}
            workout={overview.recentWorkout}
            run={overview.recentRun}
            weight={overview.recentWeight}
            onEditWeight={openWeightPanel}
          />

          <StravaImportPreview
            state={stravaPreview}
            units={overview.units}
            onImport={(activityId) => void handleStravaImport(activityId)}
          />
        </div>
      </div>

      {/* Modals */}
      {panel === "session" && (
        <SessionFlow onClose={() => setPanel(null)} onComplete={onWorkoutComplete} initialUnits={overview.units} />
      )}

      {panel === "past-workout" && (
        <Sheet titleId="past-workout-title" title="Log past workout" closeLabel="Close log past workout" onClose={() => setPanel(null)}>
          <SheetBody>
            <PastWorkoutForm
              onStart={(startTime, durationSeconds) => {
                startPastSession(startTime, durationSeconds);
                setPanel("session");
              }}
            />
          </SheetBody>
        </Sheet>
      )}

      {panel === "run" && (
        <Sheet titleId="log-run-title" title="Log run" closeLabel="Close log run" onClose={() => setPanel(null)}>
          <SheetBody>
            <LogRunPanel onSave={() => onSaved("Run saved")} />
          </SheetBody>
        </Sheet>
      )}

      {panel === "weight" && (
        <Sheet titleId="log-weight-title" title="Body weight" closeLabel="Close body weight" onClose={() => setPanel(null)}>
          <SheetBody>
            <LogWeightForm
              onSave={(mutation) => onSaved(mutation === "deleted" ? "Weigh-in deleted" : "Weigh-in saved")}
              units={overview.units}
              initialDate={weightInitialDate}
            />
          </SheetBody>
        </Sheet>
      )}
    </div>
  );
}
