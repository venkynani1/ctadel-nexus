import type { Metadata } from "next";
import Link from "next/link";
import { BackLink } from "@/components/back-link";
import { Badge, Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { ActionForm } from "@/components/ui/form";
import { can, requirePermission } from "@/lib/auth";
import { withSystem, withUser } from "@/lib/db";
import { DRIVES, integrationStatus, isDriveKey, type DriveKey } from "@/lib/microsoft/app";
import { PURPOSES, type Purpose } from "@/lib/microsoft/copies";
import { syncName } from "@/lib/microsoft/sync";
import { formatDateTime } from "@/lib/utils";
import { WORKBOOK_NAMES, type WorkbookKind } from "@/lib/workbook";
import { compareNow, setDaily, stopSaving, stopWatching, syncNow } from "../actions";

export const metadata: Metadata = { title: "Storage and sync" };
export const maxDuration = 300;

const RUN = {
  running: ["Running", "neutral"],
  succeeded: ["Done", "good"],
  failed: ["Problem", "bad"],
} as const;
const COPY = {
  pending: ["Waiting", "neutral"],
  sending: ["Sending", "neutral"],
  saved: ["Saved", "good"],
  failed: ["Not saved", "bad"],
} as const;

export default async function StoragePage() {
  const user = await requirePermission("integrations", "view");
  const manage = can(user, "integrations", "manage");
  const [status, [daily], { locations, sources, runs, copies }] = await Promise.all([
    integrationStatus(),
    withSystem((tx) => tx`select value from app_settings where key = 'daily_sync'`),
    withUser(user.id, async (tx) => ({
      locations: await tx`select purpose, integration_key, label from storage_locations`,
      sources: await tx`
        select w.id, w.kind, s.integration_key, s.file_name, s.web_url, s.last_checked_at
        from workbook_sources s join master_workbooks w on w.id = s.workbook_id order by w.kind`,
      runs: await tx`
        select id, integration_key, status, message, daily, started_at from sync_runs
        order by started_at desc limit 30`,
      // Names come only for files this person may open.
      copies: await tx`
        select c.id, c.status, c.error, c.web_url, c.created_at,
               coalesce(d.file_name, v.file_name) as file_name
        from file_copies c left join documents d on d.id = c.document_id
        left join workbook_versions v on v.id = c.workbook_version_id
        order by c.created_at desc limit 20`,
    })),
  ]);
  const connected = (["sharepoint", "onedrive"] as const).filter(
    (k) => status[k].status === "connected",
  );
  const on = daily?.value === true;
  const browse = connected.length ? (
    <>
      {connected.map((k, n) => (
        <span key={k}>
          {n > 0 && " or "}
          <Link href={`/integrations/${k}/files`} className="text-blue-600 hover:underline">
            browse {DRIVES[k].name}
          </Link>
        </span>
      ))}
    </>
  ) : (
    "connect SharePoint or OneDrive first"
  );
  const service = (key: string) => (isDriveKey(key) ? DRIVES[key as DriveKey].name : key);
  return (
    <>
      <BackLink />
      <PageHeader
        title="Storage and sync"
        description="Where copies are saved, which workbooks are watched, and what happened."
      />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle className="mb-1">Where new files are saved</CardTitle>
          <p className="mb-4 text-muted">
            This app always keeps the original. These folders get a copy.
            {manage && <> To choose a folder, {browse}.</>}
          </p>
          <ul className="space-y-4">
            {(Object.keys(PURPOSES) as Purpose[]).map((purpose) => {
              const place = locations.find((l) => l.purpose === purpose);
              return (
                <li key={purpose} className="border-t border-line pt-4">
                  <p className="font-bold text-navy-800">{PURPOSES[purpose].name}</p>
                  <p className="text-sm text-muted">{PURPOSES[purpose].text}</p>
                  <p className="my-1 break-words">
                    {place ? `${service(place.integration_key)}: ${place.label}` : "This app only"}
                  </p>
                  {manage && place && (
                    <ActionForm
                      action={stopSaving.bind(null, purpose)}
                      submit="Stop copying"
                      pendingLabel="Saving…"
                      variant="outline"
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
        <Card>
          <CardTitle className="mb-1">Master workbooks to watch</CardTitle>
          <p className="mb-4 text-muted">
            A changed file opens an import preview for you to confirm.
            {manage && <> To choose a file, {browse}.</>}
          </p>
          {sources.length === 0 ? (
            <EmptyState>No file is watched. Workbooks are uploaded by hand.</EmptyState>
          ) : (
            <ul className="space-y-4">
              {sources.map((s) => (
                <li key={s.id} className="border-t border-line pt-4">
                  <p className="font-bold text-navy-800">
                    {WORKBOOK_NAMES[s.kind as WorkbookKind]}
                  </p>
                  <p className="break-words">
                    {service(s.integration_key)}: {s.file_name}
                  </p>
                  <p className="mb-2 text-sm text-muted">
                    {s.last_checked_at
                      ? `Last checked ${formatDateTime(s.last_checked_at)}`
                      : "Not checked yet"}
                  </p>
                  {manage && (
                    <div className="flex flex-wrap items-start gap-3">
                      {can(user, "master_data", "manage") && (
                        <ActionForm
                          action={compareNow.bind(null, s.id)}
                          submit="Compare now"
                          pendingLabel="Reading the workbook…"
                        />
                      )}
                      <ActionForm
                        action={stopWatching.bind(null, s.id)}
                        submit="Stop watching"
                        pendingLabel="Saving…"
                        variant="outline"
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="lg:col-span-2">
          <CardTitle className="mb-1">Synchronization</CardTitle>
          <p className="mb-4">
            {on
              ? "Runs every day between 7 and 8 in the morning, India time."
              : "Runs only when someone presses the button."}{" "}
            It saves waiting files, checks the watched workbooks and reads new Forms responses.
          </p>
          {manage && (
            <div className="flex flex-wrap items-start gap-3">
              <ActionForm action={syncNow} submit="Sync now" pendingLabel="Synchronizing…" />
              <ActionForm
                action={setDaily.bind(null, !on)}
                submit={on ? "Turn off the daily run" : "Turn on the daily run"}
                pendingLabel="Saving…"
                variant="outline"
              />
            </div>
          )}
          <h3 className="mt-6 mb-2 font-bold text-navy-800">Log</h3>
          {runs.length === 0 ? (
            <EmptyState>Nothing has run yet.</EmptyState>
          ) : (
            <ul>
              {runs.map((r) => {
                const [text, tone] = RUN[r.status as keyof typeof RUN];
                return (
                  <li key={r.id} className="border-t border-line py-3">
                    <p className="flex flex-wrap items-center gap-x-3">
                      <Badge tone={tone}>{text}</Badge>
                      <span className="font-bold">{syncName(r.integration_key)}</span>
                      <span className="text-sm text-muted">
                        {formatDateTime(r.started_at)}, {r.daily ? "daily run" : "started by hand"}
                      </span>
                    </p>
                    {r.message && <p className="mt-1 break-words">{r.message}</p>}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {copies.length > 0 && (
          <Card className="lg:col-span-2">
            <CardTitle className="mb-3">Latest copies</CardTitle>
            <ul>
              {copies.map((c) => {
                const [text, tone] = COPY[c.status as keyof typeof COPY];
                const name = c.file_name ?? "A file you cannot open";
                return (
                  <li key={c.id} className="border-t border-line py-3">
                    <p className="flex flex-wrap items-center gap-x-3">
                      <Badge tone={tone}>{text}</Badge>
                      {c.file_name && /^https:/.test(c.web_url ?? "") ? (
                        <a
                          href={c.web_url}
                          target="_blank"
                          rel="noreferrer"
                          className="min-w-0 break-words text-blue-600 hover:underline"
                        >
                          {name}
                        </a>
                      ) : (
                        <span className="min-w-0 break-words">{name}</span>
                      )}
                      <span className="text-sm text-muted">{formatDateTime(c.created_at)}</span>
                    </p>
                    {c.error && <p className="mt-1 text-bad">{c.error}</p>}
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
