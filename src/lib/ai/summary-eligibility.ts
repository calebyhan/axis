import type { EffortTier } from "@/lib/effort-classification";

export interface RunEligibilityInput {
  distance: number;
  duration: number;
  tier: EffortTier;
}

const EASY_SKIP_DURATION_SECONDS = 25 * 60;
const EASY_SKIP_DISTANCE_METERS = 5000;

// Recovery jogs have nothing worth comparing — skip the AI call entirely rather than
// generate generic filler for a run with no signal.
export function isRunEligibleForSummary(input: RunEligibilityInput): boolean {
  if (input.tier === "easy" && (input.duration < EASY_SKIP_DURATION_SECONDS || input.distance < EASY_SKIP_DISTANCE_METERS)) {
    return false;
  }
  return true;
}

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
