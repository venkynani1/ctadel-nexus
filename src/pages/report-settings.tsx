import type { PageProps } from "@/client/page";
import { Link } from "@/client/router";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { ActionForm, SelectField } from "@/components/ui/form";
import { COLUMN_KEYS, COLUMNS } from "@/lib/reports/figures";
import { WORKBOOK_NAMES, type WorkbookKind } from "@/lib/workbook-names";
import { action } from "@/client/api";

export const title = "Report settings";

type Data = {
  source: { kind: WorkbookKind; left_out_sheets: string[] };
  sheets: { name: string; n: number }[];
  statuses: { key: string; label: string; report_column: string | null }[];
  words: { word: string; n: number; status_key: string | null }[];
};

export default function ReportSettings({
  data: { source, sheets, statuses, words },
}: PageProps<Data>) {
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
          <ActionForm action={action("save-source")} submit="Save source" pendingLabel="Saving…">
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
                      defaultChecked={!source.left_out_sheets.includes(s.name)}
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
          <ActionForm
            action={action("save-statuses")}
            submit="Save statuses"
            pendingLabel="Saving…"
          >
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
