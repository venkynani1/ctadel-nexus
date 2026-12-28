import { useEffect, useState } from "react";
import type { ReportData, ReportPayload } from "@/lib/reports/source";
import { follow, get } from "./api";
import { inBackground } from "./background";

/**
 * The rows behind every figure. They stay in memory while the app is open. Each time, the server is
 * asked with the stamp of what is here, and sends rows only when something changed.
 */
let kept: ReportData | undefined;

export async function loadReportData(): Promise<ReportData> {
  const payload = await get<ReportPayload>("report-data", {
    stamp: kept?.stamp ?? "",
  });
  if (payload.source) kept = await inBackground("readReport", payload);
  return kept!;
}
/** Nothing of one person's session is left for the next. */
export const forgetReportData = () => void (kept = undefined);

/** The rows for a page. `version` changes whenever the page loads its own data again. */
export function useReportData(wanted: boolean, version: unknown) {
  const [data, setData] = useState<ReportData | null>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    loadReportData().then(
      (d) => current && setData(d),
      (e) => current && !follow(e) && setError(e),
    );
    return () => {
      current = false;
    };
  }, [wanted, version]);
  if (error) throw error;
  return data;
}
