import { dateNumber, writeXlsx, type Cell } from "@/lib/reports/xlsx";

const YEAR =
  "Month|Category|Training Name|Unit/Account|Trainer Type|Start Date|End Date|Status|Handled By|Trainer|Vendor|Remarks";
const DEMAND =
  "Month|Category|Mode|Location|Training Name|Start Date|End Date|Timing|Duration|Trainer|Vendor|Status|Cost Per Hour|Total Cost|PR #";
const MASTERCLASS =
  "Month|Location|Training Name|Start Date|End Date|Timing|Duration|Trainer|Vendor|Status|Cost Per Hour|PR #|PO #|GRN Status";

const row = (text: string): Cell[] =>
  text
    .split("|")
    .map((v) =>
      /^\d{4}-\d\d-\d\d$/.test(v)
        ? { value: dateNumber(v), style: "date" }
        : { value: v.trim() || null },
    );

/** An invented Training Requirement Status workbook with the real sheets' headers. */
export const requirementWorkbook = (
  sheets: { year?: string[]; demand?: string[]; masterclass?: string[] },
  yearHead = YEAR,
): Buffer =>
  Buffer.from(
    writeXlsx(
      [
        ["2026", yearHead, sheets.year],
        ["Demand Based", DEMAND, sheets.demand],
        ["Masterclass", MASTERCLASS, sheets.masterclass],
      ].map(([name, head, rows]) => ({
        name: name as string,
        widths: [],
        rows: [row(head as string), ...((rows as string[]) ?? []).map(row)],
      })),
      "Test",
    ),
  );

/** October 2026: 4 completed (1 began in September), 2 on going, 1 cancelled, 1 WIP without dates, 1 repeated across sheets, 1 only in September. */
export const OCTOBER = (tag = "") => ({
  year: [
    `Sep|CTaDel|Java${tag} - Batch 1|Acme${tag}|Internal|2026-09-28|2026-10-02|Completed|Asha|T One||`,
    `Oct|CTaDel|Java${tag} - Batch 2|Acme${tag}|Internal|2026-10-05|2026-10-09|Completed|Asha|T One||`,
    `Oct|CTaDel|Go${tag}|Acmee${tag}|External|2026-10-26|2026-11-06|Completed|Asha|T Two|Vend|`,
    `Oct|Mavericks|Soft Skills${tag}|Mavericks|Internal|2026-10-12|2026-10-30|On Going|Asha|||`,
    `Oct|CTaDel|Kafka${tag}|Zen${tag}|External|||WIP|Asha|||`,
    `Sep|CTaDel|Rust${tag}|Zen${tag}|External|2026-09-01|2026-09-30|Completed|Asha|||`,
    `Oct|CTaDel|Scala${tag}|Zen${tag}|External|2026-10-01|2026-10-02|Closed|Asha|||`,
    `Oct|Demand Based|Prompt Design${tag}|Demand Based|External|2026-10-14|2026-10-14|Completed|Asha|||`,
  ],
  demand: [
    `Oct|Tech|Virtual|India|Prompt Design${tag}|2026-10-14|2026-10-14|10-12|2|T Three|Vend|Completed|1000|2000|77`,
    `Oct|Support|Virtual|India|Excel for HR${tag}|2026-10-20|2026-10-20|10-12|2|T Three|Vend|Cancelled|||`,
  ],
  masterclass: [],
});
