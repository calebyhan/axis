import { randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { LocalSupabase } from "./local-supabase";

const DAY_MS = 86_400_000;
// The server and the browser are 26 hours apart, so it is never the same date in both. Anything that
// uses the server's date by mistake fails at any time of day, not only in the evening.
export const TIME_ZONE = "Etc/GMT+12";
export const SERVER_TIME_ZONE = "Pacific/Kiritimati";

/** A made-up account of its own for each test. */
export interface Athlete {
  id: string;
  /** Signed in as the athlete, so database rules apply. */
  supabase: SupabaseClient;
  /** Bypasses database rules, for setting up and checking. */
  admin: SupabaseClient;
  cookies: { name: string; value: string }[];
}

export async function createAthlete({ url, publishableKey, secretKey }: LocalSupabase): Promise<Athlete> {
  const admin = createClient(url, secretKey, { auth: { persistSession: false } });
  const login = { email: `${randomUUID()}@example.com`, password: randomUUID() };
  const { data, error } = await admin.auth.admin.createUser({ ...login, email_confirm: true });
  if (error) throw error;

  const cookies: { name: string; value: string }[] = [];
  const supabase = createServerClient(url, publishableKey, {
    cookies: { getAll: () => cookies, setAll: (written: { name: string; value: string }[]) => { cookies.push(...written); } },
  });
  const signIn = await supabase.auth.signInWithPassword(login);
  if (signIn.error) throw signIn.error;

  return {
    id: data.user.id,
    supabase,
    admin,
    cookies: [...cookies.filter(({ value }) => value), { name: "axis-time-zone", value: encodeURIComponent(TIME_ZONE) }],
  };
}

export async function must<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as NonNullable<T>;
}

/** A loop in a park, as Strava stores it. */
const ROUTE = "_p~iF~ps|U_ulLnnqC_mqNvxq`@";

/** Ten steady weeks of running and lifting, then a week with far more running, so that a deload is due. */
export async function addTraining({ id, admin }: Athlete) {
  const dayTypes = await must(admin.from("day_types").select("id, name"));
  const dayType = (name: string) => dayTypes.find((type) => type.name === name)!.id;
  await must(admin.from("weekly_schedule").insert(
    Array.from({ length: 7 }, (_, day) => ({ user_id: id, day_of_week: day, day_type_id: day % 2 ? null : dayType("Push"), cardio_day_type_id: day % 2 ? dayType("Easy") : null }))
  ).select());

  const at = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY_MS - 60_000 * 90).toISOString();
  const days = Array.from({ length: 70 }, (_, daysAgo) => daysAgo);
  await must(admin.from("activities").insert(
    days.filter((daysAgo) => daysAgo < 7 || daysAgo % 2).map((daysAgo) => ({
      user_id: id, type: "run", source: "manual", name: "Park loop", start_time: at(daysAgo), distance: 10_000,
      duration: daysAgo < 7 ? 7200 : 3600, avg_pace: 360, summary_polyline: ROUTE,
    }))
  ).select());

  const workouts = await must(admin.from("activities").insert(
    days.filter((daysAgo) => daysAgo % 7 === 1).map((daysAgo) => ({ user_id: id, type: "workout", source: "manual", start_time: at(daysAgo + 0.2), duration: 3000 }))
  ).select("id"));
  await must(admin.from("session_sets").insert(
    workouts.flatMap((workout) => [1, 2, 3].map((set) => ({ activity_id: workout.id, exercise_id: BENCH_PRESS.id, set_number: set, reps: 5, weight: 80, rpe: 8 })))
  ).select());
  await must(admin.from("daily_checkins").insert([1, 8].map((daysAgo) => ({ user_id: id, date: at(daysAgo).slice(0, 10), body_weight: 80 }))).select());
}

/** Shared by all accounts, so it is added once before any test runs (see setup.ts). */
export const BENCH_PRESS = {
  id: "00000000-0000-4000-8000-00000000be0c", name: "Test Bench Press", category: "push", movement_pattern: "horizontal_push",
  primary_muscles: ["chest"], secondary_muscles: ["triceps"], equipment: "barbell",
};
