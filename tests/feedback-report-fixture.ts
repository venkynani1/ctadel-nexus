import writeExcelFile from "write-excel-file/node";

export type Response = {
  id?: unknown;
  text?: unknown;
  status?: string | null;
  campaign?: string | null;
  at?: unknown;
};
export type Report = {
  campaign?: unknown;
  training?: string;
  generated?: string;
  responses?: Response[];
  /** Changes the header rows, to test files that do not follow the contract. */
  summaryHead?: string[];
  responsesHead?: string[];
  sheets?: string[];
  secondSummaryRow?: boolean;
};
export const RESPONSES_HEAD = [
  "Participant Name",
  "Employee ID",
  "Email",
  " campaign id ",
  "RESPONSE ID",
  "Submitted At",
  "Trainer Delivery",
  "Validation Status",
  "Comments",
];

/**
 * An invented report as the feedback automation writes it: with a roster, scores and a Pending sheet
 * that the app must not read. A value such as { formula: "1+1" } becomes a formula.
 */
export async function feedbackReport(r: Report = {}): Promise<Buffer> {
  const campaign = r.campaign ?? "CMP-0001";
  const cell = (v: unknown) =>
    v && typeof v === "object" && "formula" in v
      ? { value: `=${v.formula}`, type: "Formula" }
      : v === null || v === undefined
        ? null
        : { value: v, type: typeof v === "number" ? Number : String };
  const summary = [
    r.summaryHead ?? ["Campaign ID", "Training Name", "Generated At", "Response Rate"],
    [
      campaign,
      r.training ?? "Kafka - Batch 1",
      r.generated ?? "2026-12-20T10:30:00+05:30",
      "SECRET-RATE",
    ],
    ...(r.secondSummaryRow ? [["CMP-0002", "Other", "2026-12-20T10:30:00+05:30", ""]] : []),
  ];
  const responses = [
    r.responsesHead ?? RESPONSES_HEAD,
    ...(r.responses ?? []).map((x, i) => [
      `SECRET-NAME ${i}`,
      `SECRET-EMP ${i}`,
      `secret${i}@example.test`,
      x.campaign === undefined ? campaign : x.campaign,
      x.id === undefined ? `R-${i + 1}` : x.id,
      x.at === undefined ? `2026-12-19T10:${String(i).padStart(2, "0")}:00+05:30` : x.at,
      4,
      x.status === undefined ? "Valid" : x.status,
      x.text,
    ]),
  ];
  const pending = [
    ["Participant Name", "Comments"],
    ["SECRET-PENDING", "SECRET-PENDING comment"],
  ];
  const all = [summary, responses, pending].map((rows) => rows.map((row) => row.map(cell)));
  const names = r.sheets ?? ["Summary", "Responses", "Pending"];
  return (await writeExcelFile(
    names.map((sheet, i) => ({ data: all[i] as never, sheet })),
  ).toBuffer()) as Buffer;
}

/** Two valid comments, one blank and one invalid. */
export const FOUR: Response[] = [
  { text: "The labs were useful." },
  { text: "First line\nSecond line, with “quotes” and தமிழ்" },
  { text: "   " },
  { text: "SECRET-EXCLUDED", status: "Invalid" },
];
