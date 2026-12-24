import { z } from "zod";
import { today } from "@/lib/dates";
import { sendFile } from "@/lib/documents/send";
import { readPeriod } from "@/lib/reports/figures";
import { FORMATS, makeReport, type Format } from "@/lib/reports/make";

const formats = z.enum(Object.keys(FORMATS) as [Format, ...Format[]]);

export const POST = (request: Request) =>
  sendFile(request, ["training_reports", "export"], (tx, form) =>
    makeReport(tx, readPeriod(form, today()), formats.parse(form.format), today()),
  );
