export type EmailRequirement = {
  course: string;
  topics: string[];
  trainer_profile: string | null;
  start_date: string | null;
  end_date: string | null;
  dates_text: string | null;
  duration: string | null;
  mode: string | null;
  location: string | null;
  participants: number | null;
  lab_requirements: string | null;
  additional_instructions: string | null;
};

export const formatDate = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));

export function describeDates(r: Pick<EmailRequirement, "start_date" | "end_date" | "dates_text">) {
  if (r.start_date && r.end_date && r.start_date !== r.end_date)
    return `${formatDate(r.start_date)} to ${formatDate(r.end_date)}`;
  if (r.start_date) return formatDate(r.start_date);
  if (r.end_date) return `By ${formatDate(r.end_date)}`;
  return r.dates_text;
}

export const enquirySubject = (r: EmailRequirement) => `Training enquiry: ${r.course}`;

/**
 * Drafted from the confirmed requirement only. Anything not provided is left out, and the client
 * account is never named: vendors do not need it to quote.
 */
export function enquiryBody(
  r: EmailRequirement,
  {
    greeting,
    sender,
    pastCourse,
  }: { greeting: string; sender: string; pastCourse?: string | null },
): string {
  const inPerson = r.mode === "In person" || r.mode === "Hybrid";
  const facts = [
    ["Course", r.course],
    ["Mode", r.mode ?? "Virtual"],
    ["Location", inPerson ? r.location : null],
    ["Tentative dates", describeDates(r)],
    ["Duration", r.duration],
    ["Participants", r.participants],
    ["Trainer profile", r.trainer_profile],
    ["Lab requirements", r.lab_requirements],
  ].filter(([, v]) => v !== null && v !== "") as [string, string | number][];

  const asks = [
    "Profile of the proposed trainer, with relevant experience",
    "Detailed Table of Contents (TOC)",
    "Commercials per hour",
    "Lab costs, if any, especially where a paid lab version is needed",
    r.duration ? "Confirmation of the training duration" : "Recommended training duration",
    describeDates(r)
      ? "Trainer availability on the tentative dates"
      : "Earliest dates the trainer is available",
    ...(inPerson ? ["Travel and stay costs for the in-person sessions, if they apply"] : []),
    "Anything else we should know",
  ];

  return [
    greeting,
    "",
    "Greetings from the CTaDel team at HexaVarsity, Hexaware.",
    "",
    ...(pastCourse
      ? [
          `Thank you for delivering "${pastCourse}" with us earlier. We have a new requirement and would like your proposal.`,
        ]
      : ["We have a training requirement and would like your proposal."]),
    "",
    "Requirement",
    ...facts.map(([k, v]) => `${k}: ${v}`),
    ...(r.topics.length ? ["", "Topics to cover", ...r.topics.map((t) => `- ${t}`)] : []),
    ...(r.additional_instructions ? ["", "Additional information", r.additional_instructions] : []),
    "",
    "Please share the following",
    ...asks.map((a, i) => `${i + 1}. ${a}`),
    "",
    "Please let us know if you need any clarification.",
    "",
    "Regards,",
    sender,
    "CTaDel, HexaVarsity",
    "Hexaware Technologies",
  ].join("\n");
}
