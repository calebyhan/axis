import type { Dispatch, SetStateAction } from "react";

/** Shared by the sections that report through the banner at the top of Settings. */
export interface SaveStatus {
  saving: boolean;
  saved: boolean;
  error: string | null;
}

export type SetSaveStatus = Dispatch<SetStateAction<SaveStatus>>;
