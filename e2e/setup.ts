import { createClient } from "@supabase/supabase-js";
import { BENCH_PRESS, must } from "./support/athlete";
import { localSupabase } from "./support/local-supabase";

export default async function setup() {
  const { url, secretKey } = localSupabase();
  await must(createClient(url, secretKey).from("exercises").upsert(BENCH_PRESS).select());
}
