"use client";

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { DayType, SessionExercise, SessionState, SessionSet } from "@/types";
import type { ExerciseFeel } from "@/lib/exercise-feel";
import { saveDraft, getDraft, clearDraft } from "@/lib/idb/session-draft";
import { pauseSessionTimer, startSessionTimer } from "@/lib/session-timer";

export type DraftSaveStatus = "idle" | "saving" | "saved" | "error";

interface SessionContextValue {
  session: SessionState | null;
  isActive: boolean;
  hasDraft: boolean;
  draft: SessionState | null;
  draftKey: string | null;
  autosaveFailed: boolean;
  draftSaveStatus: DraftSaveStatus;
  startSession: (dayType: DayType | null) => void;
  startPastSession: (startTime: Date, durationSeconds: number) => void;
  setDayTypeOverride: (dayType: DayType | null) => void;
  resumeDraft: () => void;
  discardDraft: () => void;
  addExercise: (exercise: Omit<SessionExercise, "sets">) => void;
  addSet: (exerciseId: string, set: SessionSet) => void;
  updateSet: (exerciseId: string, setIndex: number, set: SessionSet) => void;
  deleteSet: (exerciseId: string, setIndex: number) => void;
  setExerciseFeel: (exerciseId: string, feel: ExerciseFeel | null) => void;
  skipRest: () => void;
  endSession: (finalSession?: SessionState) => SessionState;
  pauseSession: () => Promise<boolean>;
  cancelSession: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<SessionState | null>(null);
  const [hasDraft, setHasDraft] = useState(false);
  const [draftData, setDraftData] = useState<SessionState | null>(null);
  const [draftKey, setDraftKey] = useState<string | null>(null);
  const [autosaveFailed, setAutosaveFailed] = useState(false);
  const [draftSaveStatus, setDraftSaveStatus] = useState<DraftSaveStatus>("idle");
  const autosaveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autosaveFailCount = useRef(0);
  const sessionRef = useRef<SessionState | null>(null);

  // Check for existing draft on mount
  useEffect(() => {
    getDraft()
      .then((result) => {
        if (result) {
          setDraftData(result.state);
          setDraftKey(result.key);
          setHasDraft(true);
        }
      })
      .catch((err) => {
        console.error("[SessionContext] Failed to load draft from IndexedDB", String(err));
      });
  }, []);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const persistDraft = useCallback(async (state: SessionState | null = sessionRef.current) => {
    if (!state) return true;
    setDraftSaveStatus("saving");
    try {
      await saveDraft(state);
      setDraftKey(state.startTime.toISOString());
      autosaveFailCount.current = 0;
      setAutosaveFailed(false);
      setDraftSaveStatus("saved");
      return true;
    } catch (err) {
      console.error("[SessionContext] Autosave failed", String(err));
      autosaveFailCount.current += 1;
      if (autosaveFailCount.current >= 2) {
        setAutosaveFailed(true);
      }
      setDraftSaveStatus("error");
      return false;
    }
  }, []);

  // Autosave shortly after edits and periodically while a session is open.
  useEffect(() => {
    if (!session) {
      if (autosaveRef.current) clearInterval(autosaveRef.current);
      return;
    }
    const flushDraft = () => {
      void persistDraft();
    };
    const flushHiddenDraft = () => {
      if (document.visibilityState === "hidden") flushDraft();
    };
    const debounce = setTimeout(() => {
      void persistDraft(session);
    }, 750);
    autosaveRef.current = setInterval(() => {
      void persistDraft();
    }, 30_000);
    document.addEventListener("visibilitychange", flushHiddenDraft);
    window.addEventListener("pagehide", flushDraft);
    return () => {
      clearTimeout(debounce);
      if (autosaveRef.current) clearInterval(autosaveRef.current);
      document.removeEventListener("visibilitychange", flushHiddenDraft);
      window.removeEventListener("pagehide", flushDraft);
    };
  }, [persistDraft, session]);

  const beginSession = useCallback((newSession: SessionState) => {
    setSession(newSession);
    setHasDraft(false);
    setDraftData(null);
    setDraftKey(null);
    autosaveFailCount.current = 0;
    setAutosaveFailed(false);
    setDraftSaveStatus("idle");
  }, []);

  const startSession = useCallback((dayType: DayType | null) => {
    const now = new Date();
    beginSession({ startTime: now, timerStartedAt: now, elapsedSeconds: 0, dayType, exercises: [] });
  }, [beginSession]);

  const startPastSession = useCallback((startTime: Date, durationSeconds: number) => {
    beginSession({ startTime, timerStartedAt: null, elapsedSeconds: durationSeconds, dayType: null, isPast: true, exercises: [] });
  }, [beginSession]);

  const setDayTypeOverride = useCallback((dayType: DayType | null) => {
    setSession((prev) => (prev ? { ...prev, dayTypeOverride: dayType } : prev));
  }, []);

  const resumeDraft = useCallback(() => {
    if (draftData) {
      const resumedDraft = startSessionTimer(draftData);
      setSession(resumedDraft);
      setHasDraft(false);
      setDraftData(null);
      autosaveFailCount.current = 0;
      setAutosaveFailed(false);
      setDraftSaveStatus("saved");
      // Keep draftKey so SessionFlow can clear it after successful save
    }
  }, [draftData]);

  const discardDraft = useCallback(() => {
    clearDraft(draftKey ?? undefined).catch(console.error);
    setHasDraft(false);
    setDraftData(null);
    setDraftKey(null);
    setDraftSaveStatus("idle");
  }, [draftKey]);

  const addExercise = useCallback((exercise: Omit<SessionExercise, "sets">) => {
    setSession((prev) => {
      if (!prev) return prev;
      if (prev.exercises.some((existing) => existing.exerciseId === exercise.exerciseId)) return prev;
      return { ...prev, exercises: [...prev.exercises, { ...exercise, sets: [] }] };
    });
  }, []);

  const addSet = useCallback(
    (exerciseId: string, set: SessionSet) => {
      const restStartedAt = Date.now();
      setSession((prev) => {
        if (!prev) return prev;
        const updatedExercises = prev.exercises.map((ex) => {
          if (ex.exerciseId !== exerciseId) return ex;
          return { ...ex, sets: [...ex.sets, set] };
        });
        return { ...prev, restStartedAt: prev.isPast ? null : restStartedAt, exercises: updatedExercises };
      });
    },
    []
  );

  const updateSet = useCallback((exerciseId: string, setIndex: number, set: SessionSet) => {
    setSession((prev) => {
      if (!prev) return prev;
      const updatedExercises = prev.exercises.map((ex) => {
        if (ex.exerciseId !== exerciseId) return ex;
        if (setIndex < 0 || setIndex >= ex.sets.length) return ex;
        const nextSets = ex.sets.map((existing, idx) => (idx === setIndex ? set : existing));
        return { ...ex, sets: nextSets };
      });
      return { ...prev, exercises: updatedExercises };
    });
  }, []);

  const deleteSet = useCallback((exerciseId: string, setIndex: number) => {
    setSession((prev) => {
      if (!prev) return prev;
      const updatedExercises = prev.exercises.map((ex) => {
        if (ex.exerciseId !== exerciseId) return ex;
        if (setIndex < 0 || setIndex >= ex.sets.length) return ex;
        return { ...ex, sets: ex.sets.filter((_, idx) => idx !== setIndex) };
      });
      return { ...prev, exercises: updatedExercises };
    });
  }, []);

  const setExerciseFeel = useCallback((exerciseId: string, feel: ExerciseFeel | null) => {
    setSession((prev) => prev && {
      ...prev,
      exercises: prev.exercises.map((ex) => (ex.exerciseId === exerciseId ? { ...ex, feel } : ex)),
    });
  }, []);

  const skipRest = useCallback(() => {
    setSession((prev) => (prev ? { ...prev, restStartedAt: null } : prev));
  }, []);

  // Returns the final session state; caller is responsible for clearDraft after DB write
  const endSession = useCallback((finalSession?: SessionState): SessionState => {
    if (!session) throw new Error("No active session");
    const completedSession = finalSession ?? session;
    setSession(null);
    setAutosaveFailed(false);
    autosaveFailCount.current = 0;
    setDraftSaveStatus("idle");
    return completedSession;
  }, [session]);

  const pauseSession = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) return true;

    const pausedSession = pauseSessionTimer(current);
    const saved = await persistDraft(pausedSession);
    if (!saved) return false;
    setSession(null);
    setHasDraft(true);
    setDraftData(pausedSession);
    setAutosaveFailed(false);
    autosaveFailCount.current = 0;
    return true;
  }, [persistDraft]);

  const cancelSession = useCallback(() => {
    clearDraft(draftKey ?? undefined).catch(console.error);
    setSession(null);
    setDraftKey(null);
    setAutosaveFailed(false);
    autosaveFailCount.current = 0;
    setDraftSaveStatus("idle");
  }, [draftKey]);

  return (
    <SessionContext.Provider
      value={{
        session,
        isActive: session !== null,
        hasDraft,
        draft: draftData,
        draftKey,
        autosaveFailed,
        draftSaveStatus,
        startSession,
        startPastSession,
        setDayTypeOverride,
        resumeDraft,
        discardDraft,
        addExercise,
        addSet,
        updateSet,
        deleteSet,
        setExerciseFeel,
        skipRest,
        endSession,
        pauseSession,
        cancelSession,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = use(SessionContext);
  if (!ctx) throw new Error("useSession must be used within SessionProvider");
  return ctx;
}
