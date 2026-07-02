export type CalendarActivity = { start_time: string; type: string; date?: string };

export type CalendarDatePlan = {
  date: string;
  hasWorkoutSlot: boolean;
  hasCardioSlot: boolean;
  workoutSatisfiedByRest: boolean;
  cardioSatisfiedByRest: boolean;
};

type ActivityKind = "workout" | "cardio";

export function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function getActivityKind(type: string): ActivityKind | null {
  if (type === "workout") return "workout";
  if (type === "run" || type === "manual_run" || type === "ride") return "cardio";
  return null;
}

function buildDayKinds(activities: CalendarActivity[]): Map<string, Set<ActivityKind>> {
  const dayKinds = new Map<string, Set<ActivityKind>>();

  for (const { start_time, type, date } of activities) {
    const kind = getActivityKind(type);
    if (!kind) continue;
    const key = date ?? localDateKey(new Date(start_time));
    const kinds = dayKinds.get(key) ?? new Set<ActivityKind>();
    kinds.add(kind);
    dayKinds.set(key, kinds);
  }

  return dayKinds;
}

function getDayCompletionCount(
  kinds: Set<ActivityKind> | undefined,
  plan?: CalendarDatePlan
): number {
  const workoutDone = !!plan?.workoutSatisfiedByRest || !!kinds?.has("workout");
  const cardioDone = !!plan?.cardioSatisfiedByRest || !!kinds?.has("cardio");

  if (plan?.hasWorkoutSlot && plan?.hasCardioSlot) return Number(workoutDone) + Number(cardioDone);
  if (plan?.hasWorkoutSlot) return workoutDone ? 1 : 0;
  if (plan?.hasCardioSlot) return cardioDone ? 1 : 0;
  return kinds ? kinds.size : 0;
}

function getRequiredCompletionCount(plan?: CalendarDatePlan): number {
  return plan?.hasWorkoutSlot && plan?.hasCardioSlot ? 2 : 1;
}

export function buildCalendarActiveDays(
  activities: CalendarActivity[],
  datePlans: CalendarDatePlan[],
  today = new Date()
): Map<string, number> {
  const dayKinds = buildDayKinds(activities);
  const map = new Map<string, number>();
  for (const [key, kinds] of dayKinds) {
    map.set(key, kinds.has("workout") && kinds.has("cardio") ? 2 : 1);
  }

  const todayKey = localDateKey(today);
  for (const plan of datePlans) {
    if (plan.date > todayKey) continue;
    const count = getDayCompletionCount(dayKinds.get(plan.date), plan);
    if (count > 0) map.set(plan.date, count);
  }

  return map;
}

export function buildActivityStreak(
  activities: CalendarActivity[],
  datePlans: CalendarDatePlan[],
  today = new Date(),
  maxDays = 120
): number {
  const dayKinds = buildDayKinds(activities);
  const plansByDate = new Map(datePlans.map((p) => [p.date, p]));
  const cursor = new Date(today);
  cursor.setHours(0, 0, 0, 0);
  let streak = 0;

  for (let i = 0; i < maxDays; i++) {
    const key = localDateKey(cursor);
    const plan = plansByDate.get(key);
    const completionCount = getDayCompletionCount(dayKinds.get(key), plan);
    const requiredCount = getRequiredCompletionCount(plan);

    if (completionCount >= requiredCount && requiredCount > 0) {
      streak++;
    } else if (i > 0) {
      break;
    }

    cursor.setDate(cursor.getDate() - 1);
  }

  return streak;
}
