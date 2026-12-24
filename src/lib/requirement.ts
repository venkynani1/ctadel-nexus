import { z } from "zod";

export const MODES = ["Virtual", "In person", "Hybrid"] as const;

/** What the AI may return. Null means the source does not say. */
export const extractedSchema = z.object({
  account: z.string().nullable(),
  course: z.string().nullable(),
  topics: z.array(z.string()),
  trainer_profile: z.string().nullable(),
  start_date: z.string().nullable(),
  end_date: z.string().nullable(),
  dates_text: z.string().nullable(),
  duration: z.string().nullable(),
  mode: z.enum(MODES).nullable(),
  location: z.string().nullable(),
  participants: z.number().int().nullable(),
  lab_requirements: z.string().nullable(),
  additional_instructions: z.string().nullable(),
});
export type Extracted = z.infer<typeof extractedSchema>;

/** Form values, all text. Blank means Not Provided. */
export type RequirementValues = {
  account: string;
  course: string;
  topics: string;
  trainer_profile: string;
  start_date: string;
  end_date: string;
  dates_text: string;
  duration: string;
  mode: string;
  location: string;
  participants: string;
  lab_requirements: string;
  additional_instructions: string;
};

export const BLANK: RequirementValues = {
  account: "",
  course: "",
  topics: "",
  trainer_profile: "",
  start_date: "",
  end_date: "",
  dates_text: "",
  duration: "",
  mode: "Virtual",
  location: "",
  participants: "",
  lab_requirements: "",
  additional_instructions: "",
};

const isDate = (v: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(v)) &&
  new Date(v).toISOString().slice(0, 10) === v;

/** AI output is treated as a suggestion: anything malformed becomes a blank for the person to fill. */
export function toValues(e: Extracted): RequirementValues {
  const text = (v: string | null) => v?.trim() ?? "";
  const date = (v: string | null) => (v && isDate(v.trim()) ? v.trim() : "");
  return {
    account: text(e.account),
    course: text(e.course),
    topics: e.topics
      .map((t) => t.trim())
      .filter(Boolean)
      .join("\n"),
    trainer_profile: text(e.trainer_profile),
    start_date: date(e.start_date),
    end_date: date(e.end_date),
    dates_text: text(e.dates_text),
    duration: text(e.duration),
    mode: e.mode ?? "Virtual",
    location: text(e.location),
    participants: e.participants !== null && e.participants > 0 ? String(e.participants) : "",
    lab_requirements: text(e.lab_requirements),
    additional_instructions: text(e.additional_instructions),
  };
}

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters.`)
    .transform((v) => v || null);
const optionalDate = z
  .string()
  .refine((v) => v === "" || isDate(v), "Enter a valid date.")
  .transform((v) => v || null);

export const requirementForm = z
  .object({
    account: optional(200),
    course: z.string().trim().min(1, "Enter the course name.").max(300),
    topics: z
      .string()
      .max(10_000)
      .transform((v) =>
        v
          .split("\n")
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    trainer_profile: optional(4000),
    start_date: optionalDate,
    end_date: optionalDate,
    dates_text: optional(300),
    duration: optional(200),
    mode: z.enum(MODES),
    location: optional(200),
    participants: z
      .string()
      .trim()
      .refine((v) => v === "" || /^[1-9]\d{0,5}$/.test(v), "Enter participants as a whole number.")
      .transform((v) => (v ? Number(v) : null)),
    lab_requirements: optional(4000),
    additional_instructions: optional(8000),
    intake_source: z.enum(["manual", "paste", "upload"]),
  })
  .refine((v) => !v.start_date || !v.end_date || v.end_date >= v.start_date, {
    message: "The end date is before the start date.",
  })
  // A virtual training has no venue, and vendors must never be told about one by mistake.
  .transform((v) => (v.mode === "Virtual" ? { ...v, location: null } : v));
export type Requirement = z.infer<typeof requirementForm>;
