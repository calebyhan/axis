export interface WorkoutExercises {
  session_sets: { exercise_id: string }[];
}

/** Exercises from the last few workouts (newest first): the latest workout's come first, regulars before one-offs. */
export function recentExerciseIds(workouts: WorkoutExercises[]): string[] {
  const seen = new Map<string, { lastWorkout: number; workouts: number }>();
  workouts.forEach((workout, index) => {
    for (const id of new Set(workout.session_sets.map((set) => set.exercise_id))) {
      const entry = seen.get(id);
      if (entry) entry.workouts += 1;
      else seen.set(id, { lastWorkout: index, workouts: 1 });
    }
  });
  return [...seen].sort(([, a], [, b]) => a.lastWorkout - b.lastWorkout || b.workouts - a.workouts).map(([id]) => id);
}
