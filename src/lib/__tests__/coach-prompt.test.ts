import { describe, expect, it } from "vitest";
import { buildCoachSystemPrompt } from "../gemini/prompts/coach";
import type { CoachContext, CoachTrainingHistory, GoalProgressEntry } from "../queries/coach";
import type { Goal } from "../../types";

function buildHistory(overrides: Partial<CoachTrainingHistory> = {}): CoachTrainingHistory {
  return {
    today: "2026-07-28",
    timeZone: "America/New_York",
    units: "metric",
    windowDays: 90,
    cardio: [
      {
        date: "2026-07-27",
        daysAgo: 1,
        type: "run",
        name: "Evening tempo",
        distanceKm: 10.02,
        durationMin: 44,
        avgPaceSecPerKm: 264,
        avgHeartrate: 168,
        maxHeartrate: 181,
        elevationGainM: 62,
        sufferScore: 94,
        notes: "legs felt heavy",
      },
    ],
    workouts: [
      {
        date: "2026-07-26",
        daysAgo: 2,
        name: null,
        dayType: "Push",
        durationMin: 58,
        notes: null,
        totalSets: 3,
        volumeKg: 2400,
        detailed: true,
        exercises: [
          {
            name: "Bench Press",
            primaryMuscles: ["chest"],
            sets: [
              { reps: 8, weight: 80, rpe: 8 },
              { reps: 6, weight: 85, rpe: 9 },
            ],
          },
        ],
      },
      {
        date: "2026-06-01",
        daysAgo: 57,
        name: null,
        dayType: "Pull",
        durationMin: 50,
        notes: null,
        totalSets: 12,
        volumeKg: 5000,
        detailed: false,
        exercises: [{ name: "Barbell Row", primaryMuscles: ["upper_back"], sets: [] }],
      },
    ],
    bodyWeight: [{ date: "2026-07-27", weight: 75.4, notes: null }],
    exerciseBests: [
      {
        name: "Bench Press",
        bestE1RM: 102,
        bestWeight: 85,
        bestReps: 6,
        bestDate: "2026-07-26",
        lastPerformed: "2026-07-26",
        sessionCount: 31,
        trendDirection: "up",
        trendDeltaE1RM: 3.5,
      },
    ],
    schedule: [
      { day: "Monday", dayType: "Push" },
      { day: "Tuesday", dayType: null },
    ],
    maxHeartRate: 190,
    hrZones: [
      { min: 0, max: 114 },
      { min: 114, max: 133 },
      { min: 133, max: 152 },
      { min: 152, max: 171 },
      { min: 171, max: -1 },
    ],
    paceZones: [
      { min: 420, max: -1 },
      { min: 360, max: 420 },
      { min: 315, max: 360 },
      { min: 285, max: 315 },
      { min: 255, max: 285 },
      { min: 0, max: 255 },
    ],
    adherence: [
      { date: "2026-07-25", daysAgo: 3, kind: "workout", planned: "Push", status: "missed", matchedActivityName: null },
      { date: "2026-07-24", daysAgo: 4, kind: "cardio", planned: "Easy Run", status: "swapped", matchedActivityName: "Evening tempo" },
    ],
    strengthBalance: {
      score: 72,
      label: "Watch",
      axes: [
        {
          id: "push_pull",
          label: "Push / Pull",
          leftLabel: "Push",
          rightLabel: "Pull",
          left: 20,
          right: 12,
          total: 32,
          score: 60,
          status: "watch",
          dominantSide: "left",
          lowSide: "right",
        },
      ],
      nudges: [
        {
          id: "n1",
          axisId: "push_pull",
          severity: "notice",
          message: "Add more pulling volume to balance out pressing.",
          suggestedPatterns: ["horizontal_pull"],
          suggestedMuscles: ["upper_back"],
          score: 60,
        },
      ],
      totals: { sets: 32, push: 20, pull: 12, upper: 28, lower: 4, frontDelt: 6, rearDelt: 4, chestTriceps: 14, back: 12 },
    },
    racePredictions: [
      { label: "5K", distanceMeters: 5000, predictedSeconds: 1230, paceSecondsPerKm: 246, confidence: "medium" },
    ],
    ...overrides,
  };
}

function buildContext(history: CoachTrainingHistory, goals: Goal[] = [], goalProgress: GoalProgressEntry[] = []): CoachContext {
  return {
    goals,
    weekly: {
      currentWeek: {
        weekStart: "2026-07-27",
        runTL: 120,
        strengthTL: 80,
        adherenceRate: 75,
        ctl: 42.1,
        atl: 51.3,
        tsb: -9.2,
        bodyWeightTrend: "maintaining",
        prCount: 1,
        prExerciseNames: ["Bench Press"],
      },
      priorWeeks: [],
      highlights: [],
    },
    history,
    goalProgress,
  };
}

describe("coach system prompt", () => {
  it("includes individual sessions with dates the model can resolve", () => {
    const prompt = buildCoachSystemPrompt(buildContext(buildHistory()));

    expect(prompt).toContain("Today is 2026-07-28");
    expect(prompt).toContain("2026-07-27 (yesterday)");
    expect(prompt).toContain("Evening tempo");
    expect(prompt).toContain("10.02 km");
    expect(prompt).toContain("HR 168/181 max bpm");
    expect(prompt).toContain("note: legs felt heavy");
  });

  it("expands sets for recent strength sessions and collapses older ones", () => {
    const prompt = buildCoachSystemPrompt(buildContext(buildHistory()));

    expect(prompt).toContain("Bench Press: 8x80 @ RPE 8, 6x85 @ RPE 9");
    expect(prompt).toContain("2026-06-01 (57d ago): Pull");
    expect(prompt).not.toContain("Barbell Row: ");
    expect(prompt).toContain("— Barbell Row");
  });

  it("says how a rated exercise felt, instead of the RPE derived from it", () => {
    const history = buildHistory();
    history.workouts[0].exercises[0].feel = "hard";
    expect(buildCoachSystemPrompt(buildContext(history))).toContain("Bench Press: 8x80, 6x85 (felt hard)");
  });

  it("carries lifetime bests (with within-window trend), body weight and the planned schedule", () => {
    const prompt = buildCoachSystemPrompt(buildContext(buildHistory()));

    expect(prompt).toContain("Bench Press: best e1RM 102 kg (6x85 on 2026-07-26)");
    expect(prompt).toContain("trending up (+3.5 kg e1RM within this window)");
    expect(prompt).toContain("2026-07-27: 75.4 kg");
    expect(prompt).toContain("- Monday: Push");
    expect(prompt).toContain("- Tuesday: rest");
  });

  it("renders weights and distances in the athlete's units", () => {
    const prompt = buildCoachSystemPrompt(buildContext(buildHistory({ units: "imperial" })));

    expect(prompt).toContain("6.23 mi");
    expect(prompt).toContain("Bench Press: 8x176.4 @ RPE 8");
    expect(prompt).toContain("(lbs, mi)");
  });

  it("states what is missing rather than leaving sections blank", () => {
    const prompt = buildCoachSystemPrompt(
      buildContext(buildHistory({ cardio: [], workouts: [], bodyWeight: [], exerciseBests: [], strengthBalance: null }))
    );

    expect(prompt).toContain("- None logged in this window.");
    expect(prompt).toContain("- No strength sets logged yet.");
    expect(prompt).toContain("- No body weight entries in this window.");
    expect(prompt).toContain("Strength balance: no strength sessions logged in this window.");
  });

  it("includes the athlete's real heart rate zone boundaries", () => {
    const prompt = buildCoachSystemPrompt(buildContext(buildHistory()));

    expect(prompt).toContain("Heart rate zones (max HR 190 bpm):");
    expect(prompt).toContain("- Zone 1 (recovery): 0–114 bpm");
    expect(prompt).toContain("- Zone 4 (threshold): 152–171 bpm");
    expect(prompt).toContain("- Zone 5 (max/anaerobic): 171+ bpm");
    expect(prompt).toContain("cannot state exact time spent in each zone");
  });

  it("includes the athlete's pace zone boundaries in their preferred units", () => {
    const prompt = buildCoachSystemPrompt(buildContext(buildHistory({ units: "imperial" })));

    expect(prompt).toContain("Pace zones:");
    expect(prompt).toContain("Recovery: slower than");
    expect(prompt).toContain("/mi");
  });

  it("lists non-completed adherence entries without restating completed ones", () => {
    const prompt = buildCoachSystemPrompt(buildContext(buildHistory()));

    expect(prompt).toContain('2026-07-25 (3d ago): planned workout — Push — missed');
    expect(prompt).toContain('2026-07-24 (4d ago): planned cardio — Easy Run — done, but on a different day than planned (logged as "Evening tempo")');
  });

  it("includes the strength balance verdict and nudges", () => {
    const prompt = buildCoachSystemPrompt(buildContext(buildHistory()));

    expect(prompt).toContain("Strength balance (Watch, score 72/100):");
    expect(prompt).toContain("Push / Pull: Push 20 vs. Pull 12 sets — watch");
    expect(prompt).toContain("Nudge: Add more pulling volume to balance out pressing.");
  });

  it("states computed goal progress and instructs the model not to recompute it", () => {
    const goal: Goal = {
      id: "g1",
      user_id: "u1",
      title: "Sub-20 5K",
      description: null,
      metric: "5k_time",
      target_value: 20,
      target_unit: "min",
      target_date: "2026-09-01",
      status: "active",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };
    const progress: GoalProgressEntry = {
      goalId: "g1",
      title: "Sub-20 5K",
      metric: "5k_time",
      targetValue: 20,
      targetUnit: "min",
      targetDate: "2026-09-01",
      daysUntilTarget: 35,
      currentValueLabel: "20:30 (medium confidence)",
      gapLabel: "0:30 slower than target",
      trackable: true,
    };
    const prompt = buildCoachSystemPrompt(buildContext(buildHistory(), [goal], [progress]));

    expect(prompt).toContain('"Sub-20 5K"');
    expect(prompt).toContain("35d until target date");
    expect(prompt).toContain("Current: 20:30 (medium confidence)");
    expect(prompt).toContain("Gap to target: 0:30 slower than target");
    expect(prompt).toContain("do not recompute, re-derive, or second-guess this arithmetic yourself");
  });

  it("flags untrackable goal metrics instead of guessing", () => {
    const goal: Goal = {
      id: "g2",
      user_id: "u1",
      title: "Bike FTP 250w",
      description: null,
      metric: "ftp",
      target_value: 250,
      target_unit: "w",
      target_date: null,
      status: "active",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };
    const progress: GoalProgressEntry = {
      goalId: "g2",
      title: "Bike FTP 250w",
      metric: "ftp",
      targetValue: 250,
      targetUnit: "w",
      targetDate: null,
      daysUntilTarget: null,
      currentValueLabel: null,
      gapLabel: null,
      trackable: false,
    };
    const prompt = buildCoachSystemPrompt(buildContext(buildHistory(), [goal], [progress]));

    expect(prompt).toContain("No automatic progress tracking for this metric yet");
  });
});
