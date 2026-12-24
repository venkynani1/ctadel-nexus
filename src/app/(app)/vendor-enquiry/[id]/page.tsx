import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/back-link";
import { EmailEditor } from "@/components/email-editor";
import { RequirementFields } from "@/components/requirement-fields";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { ActionForm, SelectField } from "@/components/ui/form";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import {
  describeDates,
  enquiryBody,
  enquirySubject,
  type EmailRequirement,
} from "@/lib/enquiry-email";
import { updateRequirement } from "../actions";

export const metadata: Metadata = { title: "Requirement" };

export default async function RequirementPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("vendor_enquiry", "view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const d = await withUser(user.id, async (tx) => {
    const [r] = await tx`
      select r.*, r.tentative_start::text as start_date, r.tentative_end::text as end_date, a.name as account,
             s.label as status
      from training_requirements r left join accounts a on a.id = r.account_id
      left join training_statuses s on s.key = r.status_key where r.id = ${id}`;
    if (!r) return null;
    return {
      r,
      accounts:
        await tx`select name from accounts where archived_at is null and merged_into is null order by lower(name)`,
      statuses: await tx`select key, label from training_statuses order by sort_order`,
    };
  });
  if (!d) notFound();
  const { r } = d;
  const email: EmailRequirement = {
    course: r.course_title,
    topics: r.topics,
    trainer_profile: r.trainer_profile,
    start_date: r.start_date,
    end_date: r.end_date,
    dates_text: r.dates_text,
    duration: r.duration_text,
    mode: r.mode,
    location: r.location,
    participants: r.participants,
    lab_requirements: r.lab_requirements,
    additional_instructions: r.additional_instructions,
  };
  const body = enquiryBody(email, user.fullName);
  const facts: [string, string | number | null][] = [
    ["Account", r.account],
    ["Topics", r.topics.join(", ") || null],
    ["Trainer profile", r.trainer_profile],
    ["Tentative dates", describeDates(email)],
    ["Duration", r.duration_text],
    ["Mode", r.mode],
    ...(r.mode === "Virtual" ? [] : [["Location", r.location] as [string, string | null]]),
    ["Participants", r.participants],
    ["Lab requirements", r.lab_requirements],
    ["Additional instructions", r.additional_instructions],
  ];

  return (
    <>
      <BackLink href="/vendor-enquiry">Vendor Enquiry</BackLink>
      <PageHeader title={r.course_title} description={`Status: ${r.status ?? "not set"}`} />
      <div className="space-y-5">
        <Card>
          <CardTitle className="mb-3">Requirement</CardTitle>
          <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-sm text-muted">{k}</dt>
                <dd className="break-words whitespace-pre-line">
                  {v ?? <span className="text-muted">Not provided</span>}
                </dd>
              </div>
            ))}
          </dl>
          {can(user, "vendor_enquiry", "edit") && (
            <details className="mt-4">
              <summary className="cursor-pointer font-bold text-blue-600">Edit requirement</summary>
              <ActionForm
                action={updateRequirement.bind(null, id)}
                submit="Save requirement"
                pendingLabel="Saving…"
                className="mt-4"
              >
                <input type="hidden" name="intake_source" value={r.intake_source ?? "manual"} />
                <RequirementFields
                  accounts={d.accounts.map((a) => a.name)}
                  values={{
                    account: r.account ?? "",
                    course: r.course_title,
                    topics: r.topics.join("\n"),
                    trainer_profile: r.trainer_profile ?? "",
                    start_date: r.start_date ?? "",
                    end_date: r.end_date ?? "",
                    dates_text: r.dates_text ?? "",
                    duration: r.duration_text ?? "",
                    mode: r.mode ?? "Virtual",
                    location: r.location ?? "",
                    participants: r.participants?.toString() ?? "",
                    lab_requirements: r.lab_requirements ?? "",
                    additional_instructions: r.additional_instructions ?? "",
                  }}
                />
                <SelectField
                  label="Requirement status"
                  name="status_key"
                  defaultValue={r.status_key ?? "wip"}
                >
                  {d.statuses.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </SelectField>
              </ActionForm>
            </details>
          )}
        </Card>

        <Card>
          <CardTitle>Email to vendors</CardTitle>
          <p className="mb-4 text-muted">
            Check it, change what you like, then copy it into Outlook. Changes here are not kept.
          </p>
          <EmailEditor key={body} subject={enquirySubject(email)} body={body} />
        </Card>
      </div>
    </>
  );
}
