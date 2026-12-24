import writeExcelFile from "write-excel-file/node";

const HEAD =
  "Month|Training Type|Category|Sub-Category|TSR related ?|Intended target audience|TSR Name|Unit|Account Name/ Source_Request|Location|Region Trained For|Mode of Training|Course_Title|Course_Start_Date|Course_End_Date|Start Time|End Time|Full Duration (Hrs)|Executed By|Trainer Type|Trainer Name|Trainer Emp ID|Nominated\n(Count)|Attended\n(Count)|Status|Total Number of Sessions Planned|Min Number of session to be Present|Feedback - Admin|Feedback - Material|Feedback - Trainer|Overall Rating|Cost (INR)|Cost (USD)|Waiver provided|Skills|Tagged to TSR|Certification|AWE Points (INR)|AWE Points Status|Trainer Email ID|Status|LMS uploaded".split(
    "|",
  );

export type Course = {
  title: string;
  start?: string | null;
  end?: string | null;
  account?: string;
  trainer?: string;
  nominated?: number | string | null;
  attended?: number;
  status?: string;
  scores?: (number | string | null)[];
};

/** An invented Metrics workbook with the real sheet's 42 columns. */
export async function metricsWorkbook(courses: Course[], drop?: string): Promise<Buffer> {
  const date = (v: string | null | undefined) =>
    v && /^\d{4}-/.test(v)
      ? { value: new Date(`${v}T00:00:00Z`), type: Date, format: "dd-mmm-yy" }
      : { value: v ?? undefined };
  const rows = courses.map((c) => {
    const row: Record<number, unknown> = Object.fromEntries(
      HEAD.map((_, i) => [i, { value: "NA" }]),
    );
    row[8] = { value: c.account ?? "Example Account" };
    row[2] = { value: "CTaDEL" };
    row[12] = { value: c.title };
    row[13] = date(c.start === undefined ? "2026-08-11" : c.start);
    row[14] = date(c.end === undefined ? "2026-09-01" : c.end);
    row[17] = { value: 8 };
    row[20] = { value: c.trainer ?? "Sample Trainer" };
    row[22] = { value: c.nominated === undefined ? 31 : (c.nominated ?? undefined) };
    row[23] = { value: c.attended ?? 20 };
    row[24] = { value: c.status ?? "Completed" };
    (c.scores ?? [4.8, 4.75, 5, 4.8]).forEach((s, i) => (row[27 + i] = { value: s ?? undefined }));
    row[40] = date("2026-09-03");
    return HEAD.map((_, i) => row[i]);
  });
  const keep = HEAD.map((h) => h !== drop);
  const sheet = [HEAD.map((value) => ({ value })), ...rows].map((r) => r.filter((_, i) => keep[i]));
  return (await writeExcelFile(sheet as never, {
    sheet: "Training Template",
  }).toBuffer()) as Buffer;
}
