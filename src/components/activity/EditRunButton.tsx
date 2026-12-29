"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { LogRunForm } from "@/components/log/LogRunForm";
import { Sheet, SheetBody } from "@/components/ui/Sheet";
import type { ManualRun } from "@/lib/manual-run";
import type { Units } from "@/types";

export function EditRunButton({ run, units }: { run: ManualRun & { id: string }; units: Units }) {
  const { refresh } = useRouter();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" aria-label="Edit run" onClick={() => setOpen(true)} className="icon-btn shrink-0">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="size-4">
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
      {open && (
        <Sheet titleId="edit-run-title" title="Edit run" closeLabel="Close edit run" onClose={() => setOpen(false)}>
          <SheetBody>
            <LogRunForm
              run={run}
              units={units}
              onSave={() => {
                setOpen(false);
                refresh();
              }}
            />
          </SheetBody>
        </Sheet>
      )}
    </>
  );
}
