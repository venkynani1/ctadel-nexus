import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { ActionForm, SelectField } from "@/components/ui/form";
import { requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { COLUMN_KEYS, COLUMNS } from "@/lib/reports/figures";
import { reportSource } from "@/lib/reports/source";
import { WORKBOOK_NAMES } from "@/lib/workbook";
import { saveSource, saveStatuses } from "../actions";

export const metadata: Metadata = { title: "Report settings" };

export default async function ReportSettings() {
  const user = await requirePermission("master_data", "manage");
  const { source, sheets, statuses, words } = await withUser(user.id, async (tx) => {
    const source = await reportSource(tx);
    return {
      source,
      sheets: await tx`
        select source_sheet as name, count(*)::int as n from training_batches
        where source = ${source.kind} and archived_at is null and source_sheet is not null
        group by 1 order by 1`,
      statuses: await tx`
        select key, label, report_column from training_statuses order by sort_order`,
      // Words the import did not recognise, with what they were matched to here.
      words: await tx`
        select min(b.source_status) as word, count(*)::int as n, m.status_key
        from training_batches b left join status_mappings m on m.source_status = lower(b.source_status)
        where b.status_key is null and b.source_status is not null and b.source = ${source.kind}
          and b.archived_at is null
        group by lower(b.source_status), m.status_key order by 1`,
    };
  });
  return (
    <>
      <PageHeader
        title="Report settings"
        description="Which records the reports count, and in which column. The dashboard follows the same settings."
      />
      <p className="mb-5">
        <Link href="/training-reports" className="text-blue-600 hover:underline">
          Back to Training Reports
        </Link>
      </p>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle className="mb-4">Source</CardTitle>
          <ActionForm action={saveSource} submit="Save source" pendingLabel="Saving…">
            <SelectField label="Workbook" name="workbook" defaultValue={source.kind}>
              {Object.entries(WORKBOOK_NAMES).map(([kind, name]) => (
                <option key={kind} value={kind}>
                  {name}
                </option>
              ))}
            </SelectField>
            <p className="text-sm text-muted">
              The two workbooks are never added together. Participants and feedback scores always
              come from {WORKBOOK_NAMES.ctadel_metrics}.
            </p>
            {sheets.length > 0 && (
              <fieldset className="space-y-2">
                <legend className="mb-1 font-bold text-navy-800">Sheets that count</legend>
                {sheets.map((s) => (
                  <label key={s.name} className="flex items-center gap-3">
                    <input type="hidden" name="sheet" value={s.name} />
                    <input
                      type="checkbox"
                      name="counted"
                      value={s.name}
                      defaultChecked={!source.leftOutSheets.includes(s.name)}
                      className="size-5"
                    />
                    {s.name} <span className="text-muted">({s.n} records)</span>
                  </label>
                ))}
              </fieldset>
            )}
          </ActionForm>
        </Card>
        <Card>
          <CardTitle className="mb-1">Statuses</CardTitle>
          <p className="mb-4 text-muted">
            The workbook keeps its own words. This decides only where each one counts.
          </p>
          <ActionForm action={saveStatuses} submit="Save statuses" pendingLabel="Saving…">
            <div className="grid gap-4 sm:grid-cols-2">
              {statuses.map((s) => (
                <SelectField
                  key={s.key}
                  label={s.label}
                  name={`column_${s.key}`}
                  defaultValue={s.report_column ?? ""}
                >
                  {COLUMN_KEYS.map((k) => (
                    <option key={k} value={k}>
                      Count as {COLUMNS[k]}
                    </option>
                  ))}
                  <option value="">Do not count, only list</option>
                </SelectField>
              ))}
            </div>
            {words.length > 0 && (
              <fieldset className="space-y-4">
                <legend className="mb-2 font-bold text-navy-800">
                  Other words in the workbook
                </legend>
                {words.map((w) => (
                  <div key={w.word}>
                    <input type="hidden" name="word" value={w.word} />
                    <SelectField
                      label={`"${w.word}" (${w.n} ${w.n === 1 ? "record" : "records"}) means`}
                      name="meaning"
                      defaultValue={w.status_key ?? ""}
                    >
                      {!w.status_key && <option value="">Not decided, only list</option>}
                      {statuses.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </SelectField>
                  </div>
                ))}
              </fieldset>
            )}
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
