"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { clearDraft, saveDraft } from "@/lib/idb/session-draft";
import { readWorkoutReference, storeWorkoutReference } from "@/lib/offline/workout-reference";
import { buildPlannedSlots, localDateStr, toISODayOfWeek } from "@/lib/planner";
import { clampRestTarget, readRestTarget, storeRestTarget } from "@/lib/rest-timer";
import { keepScreenAwake } from "@/lib/screen-wake-lock";
import { formatSessionDuration, formatSessionTimer, getSessionElapsedSeconds, pauseSessionTimer } from "@/lib/session-timer";
import { useSessionElapsedSeconds } from "@/hooks/useSessionElapsedSeconds";
import { useExerciseHistory } from "@/hooks/useExerciseHistory";
import { useLastSameTypeSession } from "@/hooks/useLastSameTypeSession";
import { rpeFor } from "@/lib/exercise-feel";
import { suggestNextSet } from "@/lib/next-set";
import { recentExerciseIds, type WorkoutExercises } from "@/lib/recent-exercises";
import { effectiveSessionDayType, resolveSavedDayType } from "@/lib/session-day-type";
import {
  computeStrengthBalance,
  mergeStrengthInputs,
  projectDayTypeToStrengthInputs,
  rankExercisesForBalance,
  sessionToStrengthInputs,
  strengthInputsCoverNudge,
  type StrengthBalanceInput,
  type StrengthBalanceSummary,
} from "@/lib/strength-balance";
import type { DayType, Exercise, MovementPattern, MuscleGroup, MuscleTag, ScheduleOverride, SessionExercise, SessionSet, SessionState, Units, WeeklyScheduleRow } from "@/types";
import { useSession } from "@/context/SessionContext";
import type { DraftSaveStatus } from "@/context/SessionContext";
import { useWorkoutSync } from "@/context/WorkoutSyncContext";
import { ExerciseSearch } from "./ExerciseSearch";
import { FeelPicker } from "./FeelPicker";
import { SetLogger } from "./SetLogger";
import { RecentStatsPanel } from "./RecentStatsPanel";
import { LastTimeStrip } from "./LastTimeStrip";
import { LastSessionCard, LastSessionSheet } from "./LastSessionCard";
import { RestControls, RestCountdown } from "./RestTimer";
import { SessionSummary } from "./SessionSummary";
import { MiniHeatmap } from "@/components/heatmap/MiniHeatmap";
import { BalanceScoreCard } from "@/components/strength/BalanceScoreCard";
import { Sheet, SheetBody } from "@/components/ui/Sheet";
import { Select } from "@/components/ui/Select";

type Step = "exercise_search" | "logging";

/** How long to wait for today's schedule before starting an untyped workout anyway. */
const SCHEDULE_WAIT_MS = 4000;

/** Workouts to look through for recently used exercises. About a month of regular training. */
const RECENT_WORKOUTS = 20;

/** In the active display unit. */
const WEIGHT_INCREMENT = 2.5;

interface Props {
  onClose: () => void;
  onComplete: (result: { queued: boolean }) => void;
  initialUnits?: Units;
}

interface LoadedData { exercises: Exercise[]; allDayTypes: DayType[]; recentExerciseIds?: string[] }
interface NavState { step: Step; activeExerciseId: string | null }
interface SaveState { saving: boolean; error: string | null; finalSession: SessionState | null; queued: boolean }
interface UserSetup { units: Units; todayDayType: DayType | null | undefined }
interface ProjectedPlanState { inputs: StrengthBalanceInput[]; sessionCount: number }
interface ExerciseRelation {
  name: string | null;
  movement_pattern: MovementPattern;
  primary_muscles: MuscleGroup[];
  secondary_muscles: MuscleGroup[];
  muscle_tags?: MuscleTag[];
}
interface WeeklySetRow {
  exercise_id: string;
  exercise?: unknown;
}

function firstRelation<T>(value: T | T[] | null | undefined): T | undefined {
  if (Array.isArray(value)) return value[0];
  return value ?? undefined;
}

function normalizeScheduleRows(rows: unknown): WeeklyScheduleRow[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    const raw = row as WeeklyScheduleRow & {
      day_type?: DayType | DayType[] | null;
      cardio_day_type?: DayType | DayType[] | null;
    };
    return {
      ...raw,
      day_type: firstRelation(raw.day_type),
      cardio_day_type: firstRelation(raw.cardio_day_type),
    };
  });
}

function normalizeExerciseRelation(raw: unknown): ExerciseRelation | null {
  if (!raw) return null;
  return (Array.isArray(raw) ? raw[0] : raw) as ExerciseRelation;
}

function startOfCurrentWeek(today = new Date()): Date {
  const sunday = new Date(today);
  sunday.setDate(today.getDate() - today.getDay());
  sunday.setHours(0, 0, 0, 0);
  return sunday;
}

function weeklyRowsToStrengthInputs(rows: WeeklySetRow[]): StrengthBalanceInput[] {
  const groups = new Map<string, StrengthBalanceInput>();

  for (const row of rows) {
    const exercise = normalizeExerciseRelation(row.exercise);
    if (!exercise) continue;

    const key = row.exercise_id;
    const existing = groups.get(key);
    if (existing) {
      existing.sets += 1;
      continue;
    }

    groups.set(key, {
      exerciseId: row.exercise_id,
      name: exercise.name ?? "Unknown exercise",
      movementPattern: exercise.movement_pattern,
      primaryMuscles: exercise.primary_muscles ?? [],
      secondaryMuscles: exercise.secondary_muscles ?? [],
      muscleTags: exercise.muscle_tags ?? [],
      sets: 1,
    });
  }

  return Array.from(groups.values());
}

function SessionStatus({ session, draftSaveStatus, restTargetSeconds, restControlsOpen, onToggleRestControls }: {
  session: SessionState;
  draftSaveStatus: DraftSaveStatus;
  restTargetSeconds: number;
  restControlsOpen: boolean;
  onToggleRestControls: () => void;
}) {
  const statusText = {
    idle: "",
    saving: "Saving draft…",
    saved: "Draft saved",
    error: "Draft not saved",
  }[draftSaveStatus];
  const elapsedSeconds = useSessionElapsedSeconds(session);

  return (
    <div className="flex items-baseline gap-2 text-[0.8125rem] text-muted">
      {session.isPast ? (
        <span className="shrink-0 text-white">
          {session.startTime.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}, {formatSessionDuration(elapsedSeconds)}
        </span>
      ) : (
        <time dateTime={`PT${elapsedSeconds}S`} className="figure text-base text-white" aria-label={`Elapsed ${formatSessionTimer(elapsedSeconds)}`}>
          {formatSessionTimer(elapsedSeconds)}
        </time>
      )}
      {session.restStartedAt != null && (
        <RestCountdown
          key={session.restStartedAt}
          startedAt={session.restStartedAt}
          targetSeconds={restTargetSeconds}
          controlsOpen={restControlsOpen}
          onToggleControls={onToggleRestControls}
        />
      )}
      <span className={`min-w-0 truncate ${draftSaveStatus === "error" ? "text-bad" : ""}`}>{statusText}</span>
    </div>
  );
}

function SessionActions({ saving, hasLoggedSets, lastSessionLabel, onViewLastSession, onEnd }: {
  saving: boolean;
  hasLoggedSets: boolean;
  lastSessionLabel: string;
  onViewLastSession: (() => void) | null;
  onEnd: () => void;
}) {
  return (
    <>
      {onViewLastSession && (
        <button type="button" onClick={onViewLastSession} aria-label={`View ${lastSessionLabel.toLowerCase()}`} title={lastSessionLabel} className="icon-btn">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="size-4">
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
            <path d="M3 3v5h5" />
            <path d="M12 8v4l3 2" />
          </svg>
        </button>
      )}
      {hasLoggedSets && (
        <button type="button" onClick={onEnd} disabled={saving} className="btn btn-primary btn-sm shrink-0">
          {saving ? "Saving…" : "Finish"}
        </button>
      )}
    </>
  );
}

function SessionTypePicker({ session, dayTypes, onChange }: {
  session: SessionState;
  dayTypes: DayType[];
  onChange: (dayType: DayType | null) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <p className="shrink-0 text-[0.9375rem] text-soft">Workout type</p>
      <div className="min-w-0 w-48">
        <Select
          value={session.dayTypeOverride?.id ?? ""}
          options={dayTypes.map((dayType) => ({ value: dayType.id, label: dayType.name }))}
          placeholder={session.dayType ? `${session.dayType.name} (scheduled)` : "Auto-detect"}
          ariaLabel="Workout type for this session"
          onChange={(id) => onChange(dayTypes.find((dayType) => dayType.id === id) ?? null)}
        />
      </div>
    </div>
  );
}

function CloseSessionPrompt({ session, exerciseName, onBackToLog, onDiscard, onReturn }: {
  session: SessionState | null;
  exerciseName: string | null;
  onBackToLog: () => void;
  onDiscard: () => void;
  onReturn: () => void;
}) {
  const elapsedSeconds = useSessionElapsedSeconds(session);
  const loggedExercises = session?.exercises.filter((exercise) => exercise.sets.length > 0) ?? [];
  const latestExercise = exerciseName ?? loggedExercises[loggedExercises.length - 1]?.name ?? "No sets logged yet";
  const setCount = loggedExercises.reduce((total, exercise) => total + exercise.sets.length, 0);

  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/70 lg:items-center lg:justify-center">
      <div className="w-full rounded-t-3xl bg-raised p-5 pb-nav lg:max-w-sm lg:rounded-3xl lg:pb-5">
        <h3 className="section-title">Leave this workout?</h3>
        <p className="mt-2 text-sm text-muted">
          {session?.isPast
            ? "You can go back to the log and finish entering it later, or discard it."
            : "You can go back to the log and keep the timer running, or discard the session."}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <time dateTime={`PT${elapsedSeconds}S`} className="figure text-white" aria-label={`Elapsed ${formatSessionTimer(elapsedSeconds)}`}>
            {formatSessionTimer(elapsedSeconds)}
          </time>
          <span className="text-muted">{latestExercise}</span>
          <span className="text-muted">{setCount} set{setCount === 1 ? "" : "s"}</span>
        </div>
        <div className="mt-4 flex flex-col gap-2">
          <button type="button" onClick={onBackToLog} className="btn btn-primary w-full">
            Back to log
          </button>
          <button type="button" onClick={onDiscard} className="btn btn-danger w-full">
            Discard workout
          </button>
          <button type="button" onClick={onReturn} className="btn w-full">
            Return to workout
          </button>
        </div>
      </div>
    </div>
  );
}

function DraftPrompt({ onResume, onDiscard }: { onResume: () => void; onDiscard: () => void }) {
  return (
    <div className="border-b border-line p-4">
      <p className="mb-3 text-[0.9375rem] font-medium">You have an unfinished workout.</p>
      <div className="flex gap-2">
        <button type="button" onClick={onResume} className="btn btn-primary flex-1">Resume</button>
        <button type="button" onClick={onDiscard} className="btn flex-1">Discard</button>
      </div>
    </div>
  );
}

function LoggedExercisesList({ session, onSelect }: {
  session: ReturnType<typeof useSession>["session"];
  onSelect: (exerciseId: string) => void;
}) {
  const logged = session?.exercises.filter((e) => e.sets.length > 0) ?? [];
  if (!logged.length) return null;
  return (
    <div>
      <h3 className="section-title mb-2 px-1">Logged</h3>
      <div className="card divide-y divide-line overflow-hidden">
        {logged.map((ex) => (
          <button key={ex.exerciseId} type="button" onClick={() => onSelect(ex.exerciseId)} className="row-hover flex w-full items-center justify-between gap-4 px-4 py-3 text-left">
            <span className="min-w-0 truncate text-[0.9375rem] font-medium">{ex.name}</span>
            <span className="shrink-0 text-[0.8125rem] text-muted">{ex.sets.length} set{ex.sets.length === 1 ? "" : "s"}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function StrengthGuidance({ balance, projectedSessionCount }: { balance: StrengthBalanceSummary; projectedSessionCount: number }) {
  if (balance.nudges.length === 0) return null;

  return (
    <div className="rounded-2xl bg-warn-fill p-4">
      <h3 className="text-sm font-semibold text-warn">
        Balance this week
        {projectedSessionCount > 0 && (
          <span className="font-normal">
            {" "}including {projectedSessionCount} planned session{projectedSessionCount === 1 ? "" : "s"}
          </span>
        )}
      </h3>
      <div className="mt-1.5 flex flex-col gap-1">
        {balance.nudges.slice(0, 2).map((nudge) => (
          <p key={nudge.id} className="text-sm leading-relaxed text-soft">
            {nudge.message}
          </p>
        ))}
      </div>
    </div>
  );
}

export function SessionFlow({ onClose, onComplete, initialUnits }: Props) {
  const { session, isActive, hasDraft, autosaveFailed, draftSaveStatus, startSession, setDayTypeOverride, resumeDraft, discardDraft, addExercise, addSet, updateSet, deleteSet, setExerciseFeel, skipRest, endSession, cancelSession } = useSession();

  const { finishWorkout } = useWorkoutSync();

  const [loadedData, setLoadedData] = useState<LoadedData>({ exercises: [], allDayTypes: [] });
  const [uiState, setUiState] = useState<NavState & { showRecentStats: boolean; showLastSession: boolean }>({ step: "exercise_search", activeExerciseId: null, showRecentStats: false, showLastSession: false });
  const [saveState, setSaveState] = useState<SaveState>({ saving: false, error: null, finalSession: null, queued: false });
  const [userSetup, setUserSetup] = useState<UserSetup>({ units: initialUnits ?? "imperial", todayDayType: undefined });
  const [weeklyStrengthInputs, setWeeklyStrengthInputs] = useState<StrengthBalanceInput[]>([]);
  const [projectedPlan, setProjectedPlan] = useState<ProjectedPlanState>({ inputs: [], sessionCount: 0 });
  const [closePromptOpen, setClosePromptOpen] = useState(false);
  const [restTargetSeconds, setRestTargetSeconds] = useState(readRestTarget);
  const [restControlsOpen, setRestControlsOpen] = useState(false);

  const { exercises, allDayTypes, recentExerciseIds: recentIds } = loadedData;
  const { step, activeExerciseId, showRecentStats, showLastSession } = uiState;
  const { saving, error: saveError, finalSession, queued } = saveState;
  const { units, todayDayType } = userSetup;

  const activeExerciseRecord = activeExerciseId ? exercises.find((e) => e.id === activeExerciseId) ?? null : null;
  const sessionExercise = session?.exercises.find((e) => e.exerciseId === activeExerciseId) ?? null;
  const activeExercise: SessionExercise | null = sessionExercise ?? (activeExerciseRecord
    ? {
        exerciseId: activeExerciseRecord.id,
        name: activeExerciseRecord.name,
        movementPattern: activeExerciseRecord.movement_pattern,
        primaryMuscles: activeExerciseRecord.primary_muscles,
        secondaryMuscles: activeExerciseRecord.secondary_muscles,
        muscleTags: activeExerciseRecord.muscle_tags ?? [],
        sets: [],
      }
    : null);
  const hasLoggedSets = (session?.exercises.some((ex) => ex.sets.length > 0) ?? false);
  const sessionStrengthInputs = useMemo(() => session ? sessionToStrengthInputs(session) : [], [session]);
  const actualWeeklyBalance = useMemo(
    () => computeStrengthBalance(
      mergeStrengthInputs([...weeklyStrengthInputs, ...sessionStrengthInputs]),
      { scopeLabel: "this week", nudgeLimit: 6 }
    ),
    [sessionStrengthInputs, weeklyStrengthInputs]
  );
  const weeklyBalance = useMemo((): StrengthBalanceSummary => {
    const nudges = actualWeeklyBalance.nudges
      .filter((nudge) => !strengthInputsCoverNudge(projectedPlan.inputs, nudge))
      .slice(0, 3);
    return { ...actualWeeklyBalance, nudges };
  }, [actualWeeklyBalance, projectedPlan.inputs]);
  const exerciseGuidanceOrder = useMemo(
    () => rankExercisesForBalance(exercises, weeklyBalance.nudges),
    [exercises, weeklyBalance.nudges]
  );
  const guidanceMuscles = useMemo(() => {
    const seen = new Set<MuscleGroup>();
    for (const nudge of weeklyBalance.nudges) {
      for (const muscle of nudge.suggestedMuscles) seen.add(muscle);
    }
    return Array.from(seen);
  }, [weeklyBalance.nudges]);
  // A resumed draft carries its own day type, which may predate today's schedule.
  const recallDayType = session ? effectiveSessionDayType(session) : todayDayType;
  // A workout entered for an earlier week says nothing about this week's balance.
  const countsThisWeek = !session || session.startTime >= startOfCurrentWeek();
  const searchDefaultMuscles = countsThisWeek && hasLoggedSets && guidanceMuscles.length > 0
    ? guidanceMuscles
    : recallDayType?.muscle_focus ?? undefined;
  // Remount on type change so muscle chips toggled for the old type don't keep filtering.
  const exerciseSearchKey = recallDayType?.id ?? "untyped";

  const coverage = useMemo((): Partial<Record<MuscleGroup, number>> => {
    if (!session) return {};
    const c: Partial<Record<MuscleGroup, number>> = {};
    for (const ex of session.exercises) {
      for (const m of ex.primaryMuscles) c[m] = (c[m] ?? 0) + ex.sets.length;
    }
    return c;
  }, [session]);

  const { summary: lastSession } = useLastSameTypeSession(recallDayType);
  const { sessions: savedHistory, loading: historyLoading } = useExerciseHistory(activeExerciseId);
  const sessionStart = session?.startTime.getTime() ?? null;
  // A workout entered afterwards continues from what came before it, not from what followed.
  const history = useMemo(
    () => (sessionStart === null ? savedHistory : savedHistory.filter((past) => Date.parse(past.startTime) < sessionStart)),
    [savedHistory, sessionStart]
  );
  const suggestion = useMemo(
    () => (sessionStart === null ? null : suggestNextSet(history, units, new Date(sessionStart))),
    [history, sessionStart, units]
  );
  const loggedExerciseIds = useMemo(
    () => new Set((session?.exercises ?? []).filter((ex) => ex.sets.length > 0).map((ex) => ex.exerciseId)),
    [session]
  );
  // Logged exercises have their own list, so they make room for the ones still to do.
  const unloggedRecentIds = useMemo(() => recentIds?.filter((id) => !loggedExerciseIds.has(id)), [loggedExerciseIds, recentIds]);
  const matchedDayTypeName = lastSession?.dayTypeId
    ? allDayTypes.find((dayType) => dayType.id === lastSession.dayTypeId)?.name ?? null
    : null;
  // Inline in the empty state, then reachable from the header once logging starts.
  const showLastSessionInline = Boolean(lastSession) && !hasLoggedSets && step === "exercise_search";

  useEffect(() => {
    const supabase = createClient();
    const today = new Date();
    const isoDay = toISODayOfWeek(today);
    const todayStr = localDateStr(today);
    const weekStart = startOfCurrentWeek(today);
    const weekEndStr = localDateStr(new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6));
    const nextWeekStart = new Date(weekStart);
    nextWeekStart.setDate(nextWeekStart.getDate() + 7);

    // Show the last known exercises right away, so a workout can start without a connection.
    const storedReference = readWorkoutReference();
    void storedReference.then((stored) => {
      if (stored) setLoadedData((prev) => (prev.exercises.length > 0 ? prev : stored));
    });

    Promise.all([
      supabase.from("exercises").select("*"),
      supabase.from("day_types").select("id, name, category, muscle_focus").eq("category", "strength"),
      supabase.auth.getUser().then(({ data: { user } }) => {
        if (!user) return null;
        return supabase.from("profiles").select("units").eq("id", user.id).single();
      }),
      supabase
        .from("weekly_schedule")
        .select("id, day_of_week, day_type_id, cardio_day_type_id, active, day_type:day_types!weekly_schedule_day_type_id_fkey(id, name, category, muscle_focus), cardio_day_type:day_types!weekly_schedule_cardio_day_type_id_fkey(id, name, category, muscle_focus)")
        .eq("active", true),
      supabase
        .from("schedule_overrides")
        .select("*")
        .gte("date", localDateStr(weekStart))
        .lte("date", weekEndStr),
      supabase
        .from("session_sets")
        .select("exercise_id, exercise:exercises!inner(name, primary_muscles, secondary_muscles, muscle_tags, movement_pattern), activities!inner(start_time, type)")
        .eq("activities.type", "workout")
        .gte("activities.start_time", weekStart.toISOString())
        .lt("activities.start_time", nextWeekStart.toISOString()),
      supabase
        .from("activities")
        .select("session_sets!inner(exercise_id)")
        .eq("type", "workout")
        .order("start_time", { ascending: false })
        .limit(RECENT_WORKOUTS),
    ]).then(async ([exercisesRes, dayTypesRes, profileRes, scheduleRes, overridesRes, weeklySetsRes, recentRes]) => {
      const dayTypes = (dayTypesRes.data ?? []) as DayType[];
      const dayTypeMap = new Map(dayTypes.map((dayType) => [dayType.id, dayType]));
      const plannedSlots = buildPlannedSlots(
        normalizeScheduleRows(scheduleRes.data),
        (overridesRes.data ?? []) as unknown as ScheduleOverride[],
        weekStart,
        dayTypeMap
      );
      const todaySlots = plannedSlots.filter((slot) => slot.dayOfWeek === isoDay);
      const workoutSlot = todaySlots.find((slot) => slot.kind === "workout");
      const dt = workoutSlot?.effective?.id === "__workout_rest__" ? null : workoutSlot?.effective;
      const futureStrengthSlots = plannedSlots.filter((slot) =>
        slot.kind === "workout" &&
        slot.date > todayStr &&
        slot.effective &&
        slot.effective.id !== "__workout_rest__" &&
        slot.effective.category === "strength"
      );
      if (exercisesRes.data && dayTypesRes.data) {
        const loaded: LoadedData = {
          exercises: exercisesRes.data as Exercise[],
          allDayTypes: dayTypes,
          recentExerciseIds: recentRes.data
            ? recentExerciseIds(recentRes.data as WorkoutExercises[])
            : (await storedReference)?.recentExerciseIds,
        };
        setLoadedData(loaded);
        void storeWorkoutReference(loaded);
      }
      setUserSetup({
        units: initialUnits ?? ((profileRes?.data?.units ?? "imperial") as Units),
        todayDayType: dt ?? null,
      });
      setWeeklyStrengthInputs(weeklyRowsToStrengthInputs((weeklySetsRes.data ?? []) as WeeklySetRow[]));
      setProjectedPlan({
        inputs: futureStrengthSlots.flatMap((slot) =>
          slot.effective ? projectDayTypeToStrengthInputs(slot.effective, { sourceId: `${slot.date}:${slot.effective.id}` }) : []
        ),
        sessionCount: futureStrengthSlots.length,
      });
    });
  }, [initialUnits]);

  // The Supabase client retries for several seconds before giving up, and nobody should stand in a
  // gym waiting for that. Without a schedule the type is picked by hand or detected on finishing.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setUserSetup((prev) => (prev.todayDayType === undefined ? { ...prev, todayDayType: null } : prev));
    }, navigator.onLine ? SCHEDULE_WAIT_MS : 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (todayDayType === undefined) return;
    if (!isActive && !hasDraft) startSession(todayDayType);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayDayType]);

  useEffect(() => {
    if (isActive) return keepScreenAwake();
  }, [isActive]);

  function handleDiscardDraft() {
    discardDraft();
    // The effect above only fires when today's type loads, which it skipped while the draft
    // was pending. If the type is still loading, that effect starts the session instead.
    if (todayDayType !== undefined) startSession(todayDayType);
  }

  function handleExerciseSelect(ex: Exercise) {
    setUiState((prev) => ({ ...prev, step: "logging", activeExerciseId: ex.id, showRecentStats: false, showLastSession: false }));
  }

  function handleSelectExerciseById(exerciseId: string) {
    const exercise = exercises.find((ex) => ex.id === exerciseId);
    if (exercise) handleExerciseSelect(exercise);
  }

  function handleAddSet(exerciseId: string, set: SessionSet) {
    const existing = session?.exercises.some((ex) => ex.exerciseId === exerciseId) ?? false;
    if (!existing) {
      const exercise = exercises.find((ex) => ex.id === exerciseId);
      if (!exercise) return;
      addExercise({
        exerciseId: exercise.id,
        name: exercise.name,
        movementPattern: exercise.movement_pattern,
        primaryMuscles: exercise.primary_muscles,
        secondaryMuscles: exercise.secondary_muscles,
        muscleTags: exercise.muscle_tags ?? [],
      });
    }
    addSet(exerciseId, set);
  }

  async function handleEndSession() {
    if (!session || saving) return;
    setSaveState((prev) => ({ ...prev, saving: true, error: null }));

    const captured = pauseSessionTimer(session);
    const key = captured.startTime.toISOString();
    const loggedExercises = captured.exercises.filter((ex) => ex.sets.length > 0);
    const workedMuscles = loggedExercises.flatMap((ex) => ex.primaryMuscles);
    const savedDayType = resolveSavedDayType(captured, workedMuscles, allDayTypes);

    const sets = loggedExercises.flatMap((ex) =>
      ex.sets.map((s, setIdx) => ({
        exercise_id: ex.exerciseId,
        set_number: setIdx + 1,
        reps: s.reps,
        weight: s.weight,
        rpe: rpeFor(ex.feel, s.rpe),
        feel: ex.feel ?? null,
      }))
    );

    const result = await finishWorkout(savedDayType?.name ?? "Workout", {
      start_time: captured.startTime.toISOString(),
      duration: getSessionElapsedSeconds(captured),
      day_type_id: savedDayType?.id ?? null,
      sets,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });

    if (result.status === "failed") {
      saveDraft(captured).catch(console.error);
      setSaveState((prev) => ({ ...prev, saving: false, error: result.error }));
      return;
    }

    endSession(captured);
    await clearDraft(key).catch(console.error);
    setSaveState((prev) => ({ ...prev, saving: false, finalSession: captured, queued: result.status === "queued" }));
  }

  function handleRestTargetChange(seconds: number) {
    const target = clampRestTarget(seconds);
    setRestTargetSeconds(target);
    storeRestTarget(target);
  }

  function handleSkipRest() {
    skipRest();
    setRestControlsOpen(false);
  }

  function handleBackToLog() {
    if (session) saveDraft(session).catch(console.error);
    setClosePromptOpen(false);
    onClose();
  }

  function handleCancelRequest() {
    if (session) {
      setClosePromptOpen(true);
      return;
    }
    onClose();
  }

  if (finalSession) {
    return (
      <Sheet titleId="session-complete-title" title={queued ? "Workout saved on this device" : "Workout saved"} size="lg">
        <SheetBody>
          {queued && (
            <p role="status" className="mb-4 rounded-xl bg-warn-fill px-4 py-3 text-sm text-warn">
              Axis couldn&apos;t be reached. This workout will sync by itself the next time the app is open with a connection.
            </p>
          )}
          <SessionSummary session={finalSession} onClose={() => onComplete({ queued })} units={units} weeklyStrengthInputs={finalSession.startTime >= startOfCurrentWeek() ? weeklyStrengthInputs : null} />
        </SheetBody>
      </Sheet>
    );
  }

  return (
    <Sheet
      titleId="workout-session-title"
      title={recallDayType?.name ? `${recallDayType.name} workout` : "Workout"}
      subtitle={session && (
        <SessionStatus
          session={session}
          draftSaveStatus={draftSaveStatus}
          restTargetSeconds={restTargetSeconds}
          restControlsOpen={restControlsOpen}
          onToggleRestControls={() => setRestControlsOpen((open) => !open)}
        />
      )}
      closeIcon="back"
      closeLabel="Back from workout session"
      onClose={handleCancelRequest}
      size="lg"
      actions={
        <SessionActions
          saving={saving}
          hasLoggedSets={hasLoggedSets}
          lastSessionLabel={recallDayType?.name ? `Last ${recallDayType.name}` : "Previous session"}
          onViewLastSession={lastSession && !showLastSessionInline
            ? () => setUiState((prev) => ({ ...prev, showLastSession: true }))
            : null}
          onEnd={handleEndSession}
        />
      }
    >
      {restControlsOpen && session?.restStartedAt != null && (
        <RestControls targetSeconds={restTargetSeconds} onChangeTarget={handleRestTargetChange} onSkip={handleSkipRest} />
      )}
      {autosaveFailed && <div role="alert" className="bg-warn-fill px-4 py-2.5 text-sm text-warn">Autosave failed. Tap Finish to save your workout manually.</div>}
      {saveError && <div role="alert" className="bg-bad-fill px-4 py-2.5 text-sm text-bad">{saveError}</div>}
      {hasDraft && <DraftPrompt onResume={resumeDraft} onDiscard={handleDiscardDraft} />}

      <SheetBody className="flex flex-col gap-6">
        {session && allDayTypes.length > 0 && (
          <SessionTypePicker session={session} dayTypes={allDayTypes} onChange={setDayTypeOverride} />
        )}

        {step === "logging" && activeExercise && session && (
          <div className="flex flex-col gap-4">
            {activeExerciseRecord && (
              <LastTimeStrip
                sessions={history}
                loading={historyLoading}
                currentSetIndex={activeExercise.sets.length}
                suggestion={suggestion}
                units={units}
                onViewHistory={() => setUiState((prev) => ({ ...prev, showRecentStats: true }))}
              />
            )}
            <SetLogger
              key={`${activeExercise.exerciseId}:${units}`}
              exerciseName={activeExercise.name}
              sets={activeExercise.sets}
              suggestedSet={suggestion}
              weightIncrement={WEIGHT_INCREMENT}
              units={units}
              onAddSet={(s) => handleAddSet(activeExercise.exerciseId, s)}
              onUpdateSet={(setIndex, set) => updateSet(activeExercise.exerciseId, setIndex, set)}
              onDeleteSet={(setIndex) => deleteSet(activeExercise.exerciseId, setIndex)}
            />
            {activeExercise.sets.length > 0 && (
              <FeelPicker
                exerciseName={activeExercise.name}
                value={activeExercise.feel ?? null}
                onChange={(feel) => setExerciseFeel(activeExercise.exerciseId, feel)}
              />
            )}
          </div>
        )}

        {session && session.exercises.some((e) => e.sets.length > 0) && (
          <div>
            <h3 className="section-title mb-3 px-1">Muscles so far</h3>
            <div className="flex justify-center">
              <div className="scale-110 origin-center">
                <MiniHeatmap coverage={coverage} />
              </div>
            </div>
          </div>
        )}

        {hasLoggedSets && countsThisWeek && (
          <BalanceScoreCard
            balance={actualWeeklyBalance}
            contextLabel="live this week"
            compact
            showInactiveAxes={false}
            showNudge={false}
          />
        )}

        {hasLoggedSets && countsThisWeek && <StrengthGuidance balance={weeklyBalance} projectedSessionCount={projectedPlan.sessionCount} />}

        {showLastSessionInline && lastSession && (
          <LastSessionCard
            summary={lastSession}
            dayTypeName={recallDayType?.name ?? null}
            matchedDayTypeName={matchedDayTypeName}
            units={units}
            loggedExerciseIds={loggedExerciseIds}
            onSelectExercise={handleSelectExerciseById}
          />
        )}

        {step === "exercise_search" && (
          <div>
            <h3 className="section-title mb-3 px-1">Choose an exercise</h3>
            <ExerciseSearch key={exerciseSearchKey} exercises={exercises} onSelect={handleExerciseSelect} defaultMuscles={searchDefaultMuscles} scoredOrder={countsThisWeek ? exerciseGuidanceOrder : undefined} recentIds={unloggedRecentIds} />
          </div>
        )}

        {step === "logging" && (
          <div>
            <h3 className="section-title mb-3 px-1">Add another exercise</h3>
            <ExerciseSearch key={exerciseSearchKey} exercises={exercises} onSelect={handleExerciseSelect} defaultMuscles={searchDefaultMuscles} scoredOrder={exerciseGuidanceOrder} collapseUntilTyped />
          </div>
        )}

        <LoggedExercisesList session={session} onSelect={(exerciseId) => setUiState((prev) => ({ ...prev, step: "logging", activeExerciseId: exerciseId }))} />
      </SheetBody>

      {showRecentStats && activeExerciseRecord && history.length > 0 && (
        <RecentStatsPanel
          exerciseName={activeExerciseRecord.name}
          sessions={history}
          units={units}
          onDismiss={() => setUiState((prev) => ({ ...prev, showRecentStats: false }))}
        />
      )}
      {showLastSession && lastSession && (
        <LastSessionSheet
          summary={lastSession}
          dayTypeName={recallDayType?.name ?? null}
          matchedDayTypeName={matchedDayTypeName}
          units={units}
          loggedExerciseIds={loggedExerciseIds}
          onSelectExercise={handleSelectExerciseById}
          onDismiss={() => setUiState((prev) => ({ ...prev, showLastSession: false }))}
        />
      )}
      {closePromptOpen && (
        <CloseSessionPrompt
          session={session}
          exerciseName={activeExercise?.name ?? null}
          onBackToLog={handleBackToLog}
          onDiscard={() => { cancelSession(); setClosePromptOpen(false); onClose(); }}
          onReturn={() => setClosePromptOpen(false)}
        />
      )}
    </Sheet>
  );
}
