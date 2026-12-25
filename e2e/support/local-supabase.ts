import { execFileSync } from "node:child_process";

export interface LocalSupabase {
  url: string;
  publishableKey: string;
  secretKey: string;
}

/** Address and keys of the local test database. Never the live one: anything not on this machine is refused. */
export function localSupabase(): LocalSupabase {
  let output: string;
  try {
    output = execFileSync("supabase", ["status", "--workdir", "e2e", "-o", "env"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    throw new Error("The test database is not running. Start it with: npm run e2e:db");
  }

  const values = new Map([...output.matchAll(/^([A-Z_]+)="?([^"\n]*)"?$/gm)].map(([, key, value]) => [key, value]));
  const url = (values.get("API_URL") ?? "").replace("127.0.0.1", "localhost");
  const publishableKey = values.get("PUBLISHABLE_KEY") ?? values.get("ANON_KEY");
  const secretKey = values.get("SECRET_KEY") ?? values.get("SERVICE_ROLE_KEY");
  if (new URL(url).hostname !== "localhost" || !publishableKey || !secretKey) {
    throw new Error("Could not read the address and keys of the test database.");
  }
  return { url, publishableKey, secretKey };
}
