import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { PendingWorkout } from "@/lib/offline/pending-workouts";

interface OfflineSchema extends DBSchema {
  pending_workouts: { key: string; value: PendingWorkout };
  reference: { key: string; value: unknown };
}

/**
 * Separate from the "axis" drafts database on purpose: raising that one's version would hang, and
 * take drafts down with it, whenever an older copy of the app is still open in another tab.
 */
export async function withOfflineDb<T>(run: (db: IDBPDatabase<OfflineSchema>) => Promise<T>): Promise<T> {
  const db = await openDB<OfflineSchema>("axis_offline", 1, {
    upgrade(database) {
      database.createObjectStore("pending_workouts", { keyPath: "key" });
      database.createObjectStore("reference");
    },
  });
  try {
    return await run(db);
  } finally {
    db.close();
  }
}
