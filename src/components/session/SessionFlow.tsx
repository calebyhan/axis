"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { saveWorkoutSession } from "@/app/(tabs)/log/actions";
import { clearDraft, saveDraft } from "@/lib/idb/session-draft";
import { buildPlannedSlots, localDateStr, toISODayOfWeek } from "@/lib/planner";
import { formatSessionTimer, getSessionElapsedSeconds, pauseSessionTimer } from "@/lib/session-timer";
import { useSessionElapsedSeconds } from "@/hooks/useSessionElapsedSeconds";
import { useLastSameTypeSession } from "@/hooks/useLastSameTypeSession";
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
import { ExerciseSearch } from "./ExerciseSearch";
import { SetLogger } from "./SetLogger";
import { RecentStatsPanel } from "./RecentStatsPanel";
import { LastTimeStrip } from "./LastTimeStrip";
import { LastSessionCard, LastSessionSheet } from "./LastSessionCard";
import { SessionSummary } from "./SessionSummary";
import { MiniHeatmap } from "@/components/heatmap/MiniHeatmap";
import { BalanceScoreCard } from "@/components/strength/BalanceScoreCard";
import { Select } from "@/components/ui/Select";

type Step = "exercise_search" | "logging";

interface Props {
  onClose: () => void;
  onComplete: () => void;
  initialUnits?: Units;
}

interface LoadedData { exercises: Exercise[]; allDayTypes: DayType[] }
interface NavState { step: Step; activeExerciseId: string | null }
interface SaveState { saving: boolean; error: string | null; finalSession: SessionState | null }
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

function SessionHeader({ session, saving, draftSaveStatus, hasLoggedSets, lastSessionLabel, onViewLastSession, onCancel, onEnd }: {
  session: SessionState | null;
  saving: boolean;
  draftSaveStatus: DraftSaveStatus;
  hasLoggedSets: boolean;
  lastSessionLabel: string | null;
  onViewLastSession: (() => void) | null;
  onCancel: () => void;
  onEnd: () => void;
}) {
  const statusText = {
    idle: "",
    saving: "Saving draft...",
    saved: "Draft saved",
    error: "Draft save failed",
  }[draftSaveStatus];
  const loggedExerciseCount = session?.exercises.filter((exercise) => exercise.sets.length > 0).length ?? 0;
  const elapsedSeconds = useSessionElapsedSeconds(session);

  return (
    <div className="flex items-center gap-3 px-4 pb-4 border-b border-border" style={{ paddingTop: "max(1rem, calc(env(safe-area-inset-top, 0px) + 0.75rem))" }}>
      <button type="button" onClick={onCancel} aria-label="Back from workout session" className="shrink-0 size-9 flex items-center justify-center rounded-full border border-white/10 text-white/55 hover:text-white hover:border-white/20 transition-colors">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="size-4"><path d="M15 18l-6-6 6-6" /></svg>
      </button>
      <div className="flex-1 min-w-0">
        <h2 id="workout-session-title" className="font-semibold">Workout Session</h2>
        {session && (
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted">
            <span>{loggedExerciseCount} exercise{loggedExerciseCount !== 1 ? "s" : ""}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={`PT${elapsedSeconds}S`} className="font-mono tabular-nums text-white/70" aria-label={`Elapsed ${formatSessionTimer(elapsedSeconds)}`}>
              {formatSessionTimer(elapsedSeconds)}
            </time>
            {statusText && (
              <>
                <span aria-hidden="true">·</span>
                <span>{statusText}</span>
              </>
            )}
          </p>
        )}
      </div>
      {onViewLastSession && (
        <button
          type="button"
          onClick={onViewLastSession}
          aria-label={lastSessionLabel ? `View ${lastSessionLabel.toLowerCase()}` : "View previous session"}
          title={lastSessionLabel ?? "Previous session"}
          className="shrink-0 size-9 flex items-center justify-center rounded-full border border-white/10 text-white/55 hover:text-white hover:border-white/20 transition-colors"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" className="size-4">
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
            <path d="M3 3v5h5" />
            <path d="M12 8v4l3 2" />
          </svg>
        </button>
      )}
      {hasLoggedSets && (
        <button type="button" onClick={onEnd} disabled={saving} className="shrink-0 px-4 py-1.5 rounded-full bg-accent text-white text-sm font-medium disabled:opacity-50 transition-opacity">
          {saving ? "Saving..." : "End"}
        </button>
      )}
    </div>
  );
}

function SessionTypePicker({ session, dayTypes, onChange }: {
  session: SessionState;
  dayTypes: DayType[];
  onChange: (dayType: DayType | null) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <p className="shrink-0 text-xs text-muted uppercase tracking-wide">Workout type</p>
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
    <div className="absolute inset-0 z-10 flex items-end bg-black/60 lg:items-center lg:justify-center">
      <div className="w-full border-t border-border bg-[#0A0A0A] p-4 lg:max-w-sm lg:rounded-2xl lg:border">
        <h3 className="font-semibold">Leave workout open?</h3>
        <p className="mt-2 text-sm text-muted">Go back to the log and keep the timer running, or discard this session.</p>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <time dateTime={`PT${elapsedSeconds}S`} className="font-mono tabular-nums text-white" aria-label={`Elapsed ${formatSessionTimer(elapsedSeconds)}`}>
            {formatSessionTimer(elapsedSeconds)}
          </time>
          <span className="text-muted">{latestExercise}</span>
          <span className="text-muted">{setCount} set{setCount === 1 ? "" : "s"}</span>
        </div>
        <div className="mt-4 flex flex-col gap-2">
          <button type="button" onClick={onBackToLog} className="w-full rounded-lg bg-accent px-4 py-2 text-sm font-medium">
            Back to log
          </button>
          <button type="button" onClick={onDiscard} className="w-full rounded-lg border border-red-400/30 px-4 py-2 text-sm text-red-300">
            Discard
          </button>
          <button type="button" onClick={onReturn} className="w-full rounded-lg border border-border px-4 py-2 text-sm text-muted">
            Return to workout
          </button>
        </div>
      </div>
    </div>
  );
}

function DraftPrompt({ onResume, onDiscard }: { onResume: () => void; onDiscard: () => void }) {
  return (
    <div className="p-4 border-b border-border">
      <p className="text-sm mb-3">Resume previous session?</p>
      <div className="flex gap-2">
        <button type="button" onClick={onResume} className="flex-1 bg-accent py-2 rounded-lg text-sm font-medium">Resume</button>
        <button type="button" onClick={onDiscard} className="flex-1 border border-border py-2 rounded-lg text-sm text-muted">Discard</button>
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
      <p className="text-xs text-muted mb-2 uppercase tracking-wide">Logged</p>
      <div className="flex flex-col gap-2">
        {logged.map((ex) => (
          <button key={ex.exerciseId} type="button" onClick={() => onSelect(ex.exerciseId)} className="card p-3 text-left flex justify-between items-center">
            <span className="text-sm font-medium">{ex.name}</span>
            <span className="text-xs text-muted">{ex.sets.length} sets</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function StrengthGuidance({ balance, projectedSessionCount }: { balance: StrengthBalanceSummary; projectedSessionCount: number }) {
  if (balance.nudges.length === 0) return null;

  return (
    <div className="rounded-xl border border-yellow-300/20 bg-yellow-300/[0.06] p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-yellow-100/65">
            {projectedSessionCount > 0 ? "Plan-Checked Balance" : "Balance"}
          </p>
          {projectedSessionCount > 0 && (
            <p className="mt-0.5 text-[11px] text-yellow-100/45">
              {projectedSessionCount} planned session{projectedSessionCount === 1 ? "" : "s"} checked
            </p>
          )}
        </div>
        {balance.score !== null && (
          <span className="rounded-full border border-yellow-300/20 px-2 py-0.5 text-[11px] font-medium text-yellow-100">
            {balance.score}
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-col gap-1.5">
        {balance.nudges.slice(0, 2).map((nudge) => (
          <p key={nudge.id} className="text-xs leading-5 text-yellow-50/90">
            {nudge.message}
          </p>
        ))}
      </div>
    </div>
  );
}

export function SessionFlow({ onClose, onComplete, initialUnits }: Props) {
  const { session, isActive, hasDraft, autosaveFailed, draftSaveStatus, startSession, setDayTypeOverride, resumeDraft, discardDraft, addExercise, addSet, updateSet, deleteSet, endSession, cancelSession } = useSession();

  const [loadedData, setLoadedData] = useState<LoadedData>({ exercises: [], allDayTypes: [] });
  const [uiState, setUiState] = useState<NavState & { showRecentStats: boolean; showLastSession: boolean }>({ step: "exercise_search", activeExerciseId: null, showRecentStats: false, showLastSession: false });
  const [saveState, setSaveState] = useState<SaveState>({ saving: false, error: null, finalSession: null });
  const [userSetup, setUserSetup] = useState<UserSetup>({ units: initialUnits ?? "imperial", todayDayType: undefined });
  const [suggestedSets, setSuggestedSets] = useState<Record<string, SessionSet | undefined>>({});
  const [weeklyStrengthInputs, setWeeklyStrengthInputs] = useState<StrengthBalanceInput[]>([]);
  const [projectedPlan, setProjectedPlan] = useState<ProjectedPlanState>({ inputs: [], sessionCount: 0 });
  const [closePromptOpen, setClosePromptOpen] = useState(false);

  const { exercises, allDayTypes } = loadedData;
  const { step, activeExerciseId, showRecentStats, showLastSession } = uiState;
  const { saving, error: saveError, finalSession } = saveState;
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
  const activeSuggestedSet = activeExerciseId ? suggestedSets[activeExerciseId] ?? null : null;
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
  const searchDefaultMuscles = hasLoggedSets && guidanceMuscles.length > 0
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
  const loggedExerciseIds = useMemo(
    () => new Set((session?.exercises ?? []).filter((ex) => ex.sets.length > 0).map((ex) => ex.exerciseId)),
    [session]
  );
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
    ]).then(([exercisesRes, dayTypesRes, profileRes, scheduleRes, overridesRes, weeklySetsRes]) => {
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
      setLoadedData({
        exercises: (exercisesRes.data ?? []) as Exercise[],
        allDayTypes: dayTypes,
      });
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

  useEffect(() => {
    if (todayDayType === undefined) return;
    if (!isActive && !hasDraft) startSession(todayDayType);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayDayType]);

  function handleDiscardDraft() {
    discardDraft();
    // The effect above only fires when today's type loads, which it skipped while the draft
    // was pending. If the type is still loading, that effect starts the session instead.
    if (todayDayType !== undefined) startSession(todayDayType);
  }

  function handleExerciseSelect(ex: Exercise) {
    setUiState((prev) => ({ ...prev, step: "logging", activeExerciseId: ex.id, showRecentStats: true, showLastSession: false }));
  }

  function handleSelectExerciseById(exerciseId: string) {
    const exercise = exercises.find((ex) => ex.id === exerciseId);
    if (exercise) handleExerciseSelect(exercise);
  }

  function handleAcceptSuggestion(set: SessionSet) {
    if (!activeExerciseId) return;
    setSuggestedSets((prev) => ({ ...prev, [activeExerciseId]: set }));
    setUiState((prev) => ({ ...prev, showRecentStats: false }));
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
    setSuggestedSets((prev) => {
      if (!prev[exerciseId]) return prev;
      const next = { ...prev };
      delete next[exerciseId];
      return next;
    });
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
        rpe: s.rpe,
      }))
    );

    const result = await saveWorkoutSession({
      start_time: captured.startTime.toISOString(),
      duration: getSessionElapsedSeconds(captured),
      day_type_id: savedDayType?.id ?? null,
      sets,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });

    if (result.error) {
      saveDraft(captured).catch(console.error);
      setSaveState((prev) => ({ ...prev, saving: false, error: result.error }));
      return;
    }

    endSession(captured);
    await clearDraft(key).catch(console.error);
    setSaveState((prev) => ({ ...prev, saving: false, finalSession: captured }));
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
      <dialog open aria-labelledby="session-complete-title" className="fixed inset-0 z-50 m-0 p-0 border-0 max-w-none max-h-none w-full h-full flex flex-col bg-background lg:bg-black/60 lg:items-center lg:justify-center lg:p-6">
        <div className="flex flex-col w-full h-full lg:h-auto lg:max-h-[90vh] lg:w-full lg:max-w-2xl lg:rounded-3xl lg:bg-[#0A0A0A] lg:border lg:border-[#1F1F1F] lg:overflow-hidden">
          <div className="flex items-center gap-3 px-4 pb-4 border-b border-border" style={{ paddingTop: "max(1rem, calc(env(safe-area-inset-top, 0px) + 0.75rem))" }}>
            <div className="size-9 shrink-0" />
            <h2 id="session-complete-title" className="flex-1 font-semibold text-center">Session Complete</h2>
            <div className="size-9 shrink-0" />
          </div>
          <div className="flex-1 overflow-y-auto px-4 py-6 pb-nav lg:pb-6">
            {saveError && <p className="text-yellow-400 text-xs mb-4 px-3 py-2 bg-yellow-400/10 rounded-lg border border-yellow-400/20">{saveError}</p>}
            <SessionSummary session={finalSession} onClose={onComplete} units={units} weeklyStrengthInputs={weeklyStrengthInputs} />
          </div>
        </div>
      </dialog>
    );
  }

  return (
    <dialog open aria-labelledby="workout-session-title" className="fixed inset-0 z-50 m-0 p-0 border-0 max-w-none max-h-none w-full h-full flex flex-col bg-background lg:bg-black/60 lg:items-center lg:justify-center lg:p-6">
    <div className="flex flex-col w-full h-full lg:h-auto lg:max-h-[90vh] lg:w-full lg:max-w-2xl lg:rounded-3xl lg:bg-[#0A0A0A] lg:border lg:border-[#1F1F1F] lg:overflow-hidden">
      <SessionHeader
        session={session}
        saving={saving}
        draftSaveStatus={draftSaveStatus}
        hasLoggedSets={hasLoggedSets}
        lastSessionLabel={recallDayType?.name ? `Last ${recallDayType.name}` : "Previous session"}
        onViewLastSession={lastSession && !showLastSessionInline
          ? () => setUiState((prev) => ({ ...prev, showLastSession: true }))
          : null}
        onCancel={handleCancelRequest}
        onEnd={handleEndSession}
      />

      {autosaveFailed && <div className="px-4 py-2 bg-yellow-900/30 border-b border-yellow-700/40 text-xs text-yellow-400">Auto-save failed - tap End to save your workout manually.</div>}
      {saveError && <div className="px-4 py-2 bg-red-900/30 border-b border-red-700/40 text-xs text-red-400">{saveError}</div>}
      {hasDraft && <DraftPrompt onResume={resumeDraft} onDiscard={handleDiscardDraft} />}

      <div className="flex-1 overflow-y-auto p-4 pb-nav flex flex-col gap-6">
        {session && allDayTypes.length > 0 && (
          <SessionTypePicker session={session} dayTypes={allDayTypes} onChange={setDayTypeOverride} />
        )}

        {step === "logging" && activeExercise && session && (
          <div className="card p-4 flex flex-col gap-3">
            {activeExerciseRecord && (
              <LastTimeStrip
                exercise={activeExerciseRecord}
                currentSetIndex={activeExercise.sets.length}
                units={units}
                onViewHistory={() => setUiState((prev) => ({ ...prev, showRecentStats: true }))}
              />
            )}
            <SetLogger
              key={[
                activeExercise.exerciseId,
                units,
                activeSuggestedSet?.weight ?? "manual",
                activeSuggestedSet?.reps ?? "manual",
                activeSuggestedSet?.rpe ?? "manual",
              ].join(":")}
              exerciseName={activeExercise.name}
              sets={activeExercise.sets}
              suggestedSet={activeSuggestedSet}
              weightIncrement={2.5}
              units={units}
              onAddSet={(s) => handleAddSet(activeExercise.exerciseId, s)}
              onUpdateSet={(setIndex, set) => updateSet(activeExercise.exerciseId, setIndex, set)}
              onDeleteSet={(setIndex) => deleteSet(activeExercise.exerciseId, setIndex)}
            />
          </div>
        )}

        {session && session.exercises.some((e) => e.sets.length > 0) && (
          <div>
            <p className="text-xs text-muted mb-2 uppercase tracking-wide">Coverage</p>
            <div className="flex justify-center">
              <div className="scale-110 origin-center">
                <MiniHeatmap coverage={coverage} />
              </div>
            </div>
          </div>
        )}

        {hasLoggedSets && (
          <BalanceScoreCard
            balance={actualWeeklyBalance}
            contextLabel="live this week"
            compact
            showInactiveAxes={false}
            showNudge={false}
          />
        )}

        {hasLoggedSets && <StrengthGuidance balance={weeklyBalance} projectedSessionCount={projectedPlan.sessionCount} />}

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
            <p className="text-xs text-muted mb-2 uppercase tracking-wide">Choose exercise</p>
            <ExerciseSearch key={exerciseSearchKey} exercises={exercises} onSelect={handleExerciseSelect} defaultMuscles={searchDefaultMuscles} scoredOrder={exerciseGuidanceOrder} />
          </div>
        )}

        {step === "logging" && (
          <div>
            <p className="text-xs text-muted mb-2 uppercase tracking-wide">Add another exercise</p>
            <ExerciseSearch key={exerciseSearchKey} exercises={exercises} onSelect={handleExerciseSelect} defaultMuscles={searchDefaultMuscles} scoredOrder={exerciseGuidanceOrder} collapseUntilTyped />
          </div>
        )}

        <LoggedExercisesList session={session} onSelect={(exerciseId) => setUiState((prev) => ({ ...prev, step: "logging", activeExerciseId: exerciseId }))} />
      </div>

      {showRecentStats && activeExerciseRecord && (
        <RecentStatsPanel
          exercise={activeExerciseRecord}
          weightIncrement={2.5}
          units={units}
          onAcceptSuggestion={handleAcceptSuggestion}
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
    </div>
    </dialog>
  );
}
