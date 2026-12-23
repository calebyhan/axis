import {
  createPortableData,
  portableSelect,
  type PortableRow,
  type PortableTable,
  type PreparedPortableImport,
} from "@/lib/data-portability";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import type { SupabaseClient } from "@supabase/supabase-js";

function rowsFromResult(data: unknown): PortableRow[] {
  return Array.isArray(data) ? data.filter((row): row is PortableRow => typeof row === "object" && row !== null && !Array.isArray(row)) : [];
}

function rowFromResult(data: unknown): PortableRow | null {
  return typeof data === "object" && data !== null && !Array.isArray(data) ? data as PortableRow : null;
}

function chunkRows<T>(rows: T[], size = 250): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < rows.length; i += size) chunks.push(rows.slice(i, i + size));
  return chunks;
}

/** Reads everything an export contains. */
export async function buildPortableExport(supabase: SupabaseClient) {
  const { data: authData } = await supabase.auth.getUser();
  const userId = authData.user?.id;
  if (!userId) throw new Error("Not authenticated.");

  const readAll = async (table: Exclude<PortableTable, "profile" | "notification_preferences">, orderBy: string) => {
    const { data, error } = await fetchAllRows(() =>
      supabase.from(table).select(portableSelect(table)).order(orderBy).order("id")
    );
    if (error) throw new Error(`Could not export ${table.replaceAll("_", " ")}.`);
    return rowsFromResult(data);
  };

  // Row-level security already limits these reads to what this account may see.
  const [
    profileRes,
    notificationPreferencesRes,
    day_types,
    weekly_schedule,
    schedule_overrides,
    planned_slots,
    activities,
    session_sets,
    daily_checkins,
    goals,
    coach_conversations,
    coach_messages,
  ] = await Promise.all([
    supabase.from("profiles").select(portableSelect("profile")).eq("id", userId).maybeSingle(),
    supabase
      .from("notification_preferences")
      .select(portableSelect("notification_preferences"))
      .eq("user_id", userId)
      .maybeSingle(),
    readAll("day_types", "name"),
    readAll("weekly_schedule", "day_of_week"),
    readAll("schedule_overrides", "date"),
    readAll("planned_slots", "date"),
    readAll("activities", "start_time"),
    readAll("session_sets", "created_at"),
    readAll("daily_checkins", "date"),
    readAll("goals", "created_at"),
    readAll("coach_conversations", "created_at"),
    readAll("coach_messages", "created_at"),
  ]);

  if (profileRes.error) throw new Error("Could not export profile.");
  if (notificationPreferencesRes.error) throw new Error("Could not export notification preferences.");

  return createPortableData({
    profile: rowFromResult(profileRes.data),
    notification_preferences: rowFromResult(notificationPreferencesRes.data),
    day_types,
    weekly_schedule,
    schedule_overrides,
    planned_slots,
    activities,
    session_sets,
    daily_checkins,
    goals,
    coach_conversations,
    coach_messages,
  });
}

async function upsertPortableRows(supabase: SupabaseClient, table: string, rows: PortableRow[], onConflict: string) {
  const results = await Promise.all(chunkRows(rows).map((chunk) => supabase.from(table).upsert(chunk, { onConflict })));
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(`${table}: ${failed.error.message}`);
}

async function insertPortableRows(supabase: SupabaseClient, table: string, rows: PortableRow[]) {
  const results = await Promise.all(chunkRows(rows).map((chunk) => supabase.from(table).insert(chunk)));
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(`${table}: ${failed.error.message}`);
}

async function insertMissingDayTypes(supabase: SupabaseClient, rows: PortableRow[]) {
  if (rows.length === 0) return;
  const ids = rows.map((row) => row.id).filter((id): id is string => typeof id === "string" && id.length > 0);
  if (ids.length === 0) {
    await insertPortableRows(supabase, "day_types", rows);
    return;
  }

  const { data, error } = await supabase.from("day_types").select("id").in("id", ids);
  if (error) throw new Error(`day_types: ${error.message}`);

  const existing = new Set(rowsFromResult(data).map((row) => row.id).filter((id): id is string => typeof id === "string"));
  const missing = rows.filter((row) => typeof row.id !== "string" || !existing.has(row.id));
  if (missing.length > 0) await insertPortableRows(supabase, "day_types", missing);
}

/** Writes a prepared import, parents before the rows that reference them. */
export async function applyPortableImport(supabase: SupabaseClient, data: PreparedPortableImport) {
  await Promise.all([
    data.profile ? upsertPortableRows(supabase, "profiles", [data.profile], "id") : Promise.resolve(),
    data.notification_preferences ? upsertPortableRows(supabase, "notification_preferences", [data.notification_preferences], "user_id") : Promise.resolve(),
    insertMissingDayTypes(supabase, data.day_types),
    upsertPortableRows(supabase, "activities", data.activities, "id"),
    upsertPortableRows(supabase, "daily_checkins", data.daily_checkins, "user_id,date"),
    upsertPortableRows(supabase, "goals", data.goals, "id"),
    upsertPortableRows(supabase, "coach_conversations", data.coach_conversations, "id"),
  ]);
  await Promise.all([
    upsertPortableRows(supabase, "weekly_schedule", data.weekly_schedule, "user_id,day_of_week"),
    upsertPortableRows(supabase, "schedule_overrides", data.schedule_overrides, "user_id,date,slot"),
    upsertPortableRows(supabase, "planned_slots", data.planned_slots, "user_id,date,slot"),
    upsertPortableRows(supabase, "coach_messages", data.coach_messages, "id"),
  ]);

  if (data.session_sets.length > 0) {
    const activityIds = Array.from(
      new Set(data.session_sets.map((row) => row.activity_id).filter((id): id is string => typeof id === "string"))
    );
    const deleteResults = await Promise.all(chunkRows(activityIds).map((chunk) => supabase.from("session_sets").delete().in("activity_id", chunk)));
    const deleteFailed = deleteResults.find((r) => r.error);
    if (deleteFailed?.error) throw new Error(`session_sets: ${deleteFailed.error.message}`);
    await insertPortableRows(supabase, "session_sets", data.session_sets);
  }
}
