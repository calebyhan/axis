"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ProblemReports } from "@/components/settings/ProblemReports";
import { Section } from "@/components/settings/Section";
import {
  coercePortableData,
  countPortableRows,
  parsePortableJson,
  portableDataFromCsv,
  portableDataToCsv,
  preparePortableImport,
  type PortableFormat,
} from "@/lib/data-portability";
import { applyPortableImport, buildPortableExport } from "@/lib/portable-transfer";
import { deleteAxisCaches } from "@/lib/pwa/offline-caches";
import { createClient } from "@/lib/supabase/client";

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function downloadFile(filename: string, contents: string, type: string) {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function DataSettings() {
  const supabase = createClient();
  const { refresh } = useRouter();
  const jsonImportInputRef = useRef<HTMLInputElement>(null);
  const csvImportInputRef = useRef<HTMLInputElement>(null);
  const [cacheStatus, setCacheStatus] = useState<{
    clearing: boolean;
    message: string | null;
    error: string | null;
  }>({ clearing: false, message: null, error: null });
  const [portableStatus, setPortableStatus] = useState<{
    exporting: PortableFormat | null;
    importing: PortableFormat | null;
    message: string | null;
    error: string | null;
  }>({ exporting: null, importing: null, message: null, error: null });

  async function exportData(format: PortableFormat) {
    if (portableStatus.exporting) return;
    setPortableStatus({ exporting: format, importing: null, message: null, error: null });

    try {
      const data = await buildPortableExport(supabase);
      const date = localDateKey(new Date());
      if (format === "json") {
        downloadFile(`axis-export-${date}.json`, JSON.stringify(data, null, 2), "application/json");
      } else {
        downloadFile(`axis-export-${date}.csv`, portableDataToCsv(data), "text/csv");
      }
      setPortableStatus({
        exporting: null,
        importing: null,
        message: `Exported ${countPortableRows(data)} records.`,
        error: null,
      });
    } catch (err) {
      console.error("[settings] export failed", err);
      setPortableStatus({
        exporting: null,
        importing: null,
        message: null,
        error: err instanceof Error ? err.message : "Failed to export data.",
      });
    }
  }

  async function importData(format: PortableFormat, file: File | null) {
    if (!file || portableStatus.importing) return;
    setPortableStatus({ exporting: null, importing: format, message: null, error: null });

    try {
      const text = await file.text();
      const parsed = format === "csv" ? portableDataFromCsv(text) : parsePortableJson(text);
      const { data: authData } = await supabase.auth.getUser();
      const userId = authData.user?.id;
      if (!userId) throw new Error("Not authenticated.");

      const prepared = preparePortableImport(coercePortableData(parsed), userId);
      const recordCount = countPortableRows(prepared);
      if (recordCount === 0) throw new Error("No portable Axis records found.");
      if (!window.confirm(`Import ${recordCount} records into this account? Existing matching rows may be updated.`)) {
        setPortableStatus({ exporting: null, importing: null, message: null, error: null });
        return;
      }

      await applyPortableImport(supabase, prepared);
      setPortableStatus({
        exporting: null,
        importing: null,
        message: `Imported ${recordCount} records.`,
        error: null,
      });
      refresh();
    } catch (err) {
      console.error("[settings] import failed", err);
      setPortableStatus({
        exporting: null,
        importing: null,
        message: null,
        error: err instanceof Error ? err.message : "Failed to import data.",
      });
    }
  }

  function handleImportFile(format: PortableFormat, file: File | null) {
    void importData(format, file);
  }

  async function clearOfflineCache() {
    if (cacheStatus.clearing) return;
    if (!("caches" in window)) {
      setCacheStatus({ clearing: false, message: null, error: "Offline cache is not available in this browser." });
      return;
    }

    setCacheStatus({ clearing: true, message: null, error: null });

    try {
      const clearedCount = await deleteAxisCaches();
      setCacheStatus({
        clearing: false,
        message: clearedCount === 0 ? "Offline cache was already empty." : "Offline cache cleared.",
        error: null,
      });
      setTimeout(() => setCacheStatus((prev) => ({ ...prev, message: null })), 2500);
    } catch {
      setCacheStatus({ clearing: false, message: null, error: "Failed to clear offline cache. Please try again." });
    }
  }

  return (
    <Section title="Data and storage">
      <div className="card p-5 flex flex-col gap-3">
        <div>
          <div className="text-[0.9375rem] font-medium">Export</div>
          <div className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted">
            Includes profile preferences, schedule, overrides, planned slots, day types, activities, sets, check-ins, goals, and coach chats.
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void exportData("json")}
            disabled={!!portableStatus.exporting || !!portableStatus.importing}
            className="btn w-full"
          >
            {portableStatus.exporting === "json" ? "Exporting…" : "Export JSON"}
          </button>
          <button
            type="button"
            onClick={() => void exportData("csv")}
            disabled={!!portableStatus.exporting || !!portableStatus.importing}
            className="btn w-full"
          >
            {portableStatus.exporting === "csv" ? "Exporting…" : "Export CSV"}
          </button>
        </div>

        <div className="-mx-5 h-px bg-line" />

        <div>
          <div className="text-[0.9375rem] font-medium">Import</div>
          <div className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted">
            Merges an Axis JSON or CSV export into this account.
          </div>
        </div>
        {(portableStatus.message || portableStatus.error) && (
          <div className={`text-xs ${portableStatus.error ? "text-bad" : "text-good"}`}>
            {portableStatus.error ?? portableStatus.message}
          </div>
        )}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => jsonImportInputRef.current?.click()}
            disabled={!!portableStatus.exporting || !!portableStatus.importing}
            className="btn w-full"
          >
            {portableStatus.importing === "json" ? "Importing…" : "Import JSON"}
          </button>
          <button
            type="button"
            onClick={() => csvImportInputRef.current?.click()}
            disabled={!!portableStatus.exporting || !!portableStatus.importing}
            className="btn w-full"
          >
            {portableStatus.importing === "csv" ? "Importing…" : "Import CSV"}
          </button>
        </div>
        <input
          ref={jsonImportInputRef}
          aria-hidden="true"
          tabIndex={-1}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            handleImportFile("json", e.currentTarget.files?.[0] ?? null);
            e.currentTarget.value = "";
          }}
        />
        <input
          ref={csvImportInputRef}
          aria-hidden="true"
          tabIndex={-1}
          type="file"
          accept="text/csv,.csv"
          className="hidden"
          onChange={(e) => {
            handleImportFile("csv", e.currentTarget.files?.[0] ?? null);
            e.currentTarget.value = "";
          }}
        />

        <div className="-mx-5 h-px bg-line" />

        <div>
          <div className="text-[0.9375rem] font-medium">Offline storage</div>
          <div className="mt-0.5 text-[0.8125rem] leading-relaxed text-muted">
            Clears offline pages, static assets, and cached read-only API responses.
          </div>
        </div>
        {(cacheStatus.message || cacheStatus.error) && (
          <div className={`text-xs ${cacheStatus.error ? "text-bad" : "text-good"}`}>
            {cacheStatus.error ?? cacheStatus.message}
          </div>
        )}
        <button
          type="button"
          onClick={() => void clearOfflineCache()}
          disabled={cacheStatus.clearing}
          className="btn w-full"
        >
          {cacheStatus.clearing ? "Clearing…" : "Clear offline cache"}
        </button>

        <div className="-mx-5 h-px bg-line" />

        <ProblemReports />
      </div>
    </Section>
  );
}
