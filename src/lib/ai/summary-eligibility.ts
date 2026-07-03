export interface WorkoutEligibilityInput {
  exerciseCount: number;
  totalSets: number;
}

const MIN_EXERCISE_COUNT = 2;
const MIN_TOTAL_SETS = 6;

// Single-exercise or very short sessions don't have enough history to compare against.
export function isWorkoutEligibleForSummary(input: WorkoutEligibilityInput): boolean {
  if (input.exerciseCount < MIN_EXERCISE_COUNT || input.totalSets < MIN_TOTAL_SETS) return false;
  return true;
}
