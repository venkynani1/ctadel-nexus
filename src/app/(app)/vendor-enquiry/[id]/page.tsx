import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RequirementFields } from "@/components/requirement-fields";
import { Badge, Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { ActionForm, SelectField } from "@/components/ui/form";
import { VendorPicker } from "@/components/vendor-picker";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { describeDates } from "@/lib/enquiry-email";
import { formatDateTime } from "@/lib/utils";
import { vendorOptions } from "@/lib/vendor-suggestions";
import { createEnquiry, updateRequirement } from "../actions";

export const metadata: Metadata = { title: "Requirement" };

export default async function RequirementPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("vendor_enquiry", "view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const canDraft = can(user, "vendor_enquiry", "create") && can(user, "vendors", "view");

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
      enquiries: await tx`
        select e.id, e.mode, e.created_at, count(x.id)::int as recipients,
               count(x.marked_sent_at)::int as sent, count(x.replied_at)::int as replied
        from vendor_enquiries e join enquiry_recipients x on x.enquiry_id = e.id
        where e.requirement_id = ${id} group by e.id order by e.created_at desc`,
      vendors: canDraft
        ? await vendorOptions(tx, { course: r.course_title, topics: r.topics })
        : [],
    };
  });
  if (!d) notFound();
  const { r } = d;
  const facts: [string, string | number | null][] = [
    ["Account", r.account],
    ["Topics", r.topics.join(", ") || null],
    ["Trainer profile", r.trainer_profile],
    ["Tentative dates", describeDates(r as never)],
    ["Duration", r.duration_text],
    ["Mode", r.mode],
    ...(r.mode === "Virtual" ? [] : [["Location", r.location] as [string, string | null]]),
    ["Participants", r.participants],
    ["Lab requirements", r.lab_requirements],
    ["Additional instructions", r.additional_instructions],
  ];

  return (
    <>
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

        {d.enquiries.length > 0 && (
          <Card>
            <CardTitle className="mb-3">Emails drafted</CardTitle>
            <ul className="divide-y divide-line">
              {d.enquiries.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <Link
                    href={`/vendor-enquiry/emails/${e.id}`}
                    className="font-bold text-blue-600 hover:underline"
                  >
                    {e.mode === "group" ? "Group email" : "Individual emails"} to {e.recipients}{" "}
                    {e.recipients === 1 ? "contact" : "contacts"}
                  </Link>
                  <span className="text-sm text-muted">{formatDateTime(e.created_at)}</span>
                  <Badge tone={e.replied ? "good" : "neutral"}>
                    {e.sent === 0 ? "Draft" : `${e.sent} sent, ${e.replied} replied`}
                  </Badge>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {canDraft && (
          <Card>
            <CardTitle>Choose vendors</CardTitle>
            <p className="mb-4 text-muted">
              Suggested vendors come first, based only on your records: past trainings,
              specializations, trainer profiles and quotations.
            </p>
            {d.vendors.length === 0 ? (
              <EmptyState>
                No vendor has a contact yet. Add one in the{" "}
                <Link href="/vendors" className="text-blue-600 underline">
                  Vendor Database
                </Link>
                .
              </EmptyState>
            ) : (
              <VendorPicker
                action={createEnquiry.bind(null, id)}
                vendors={d.vendors}
                show={{
                  rates: can(user, "vendor_commercials", "view"),
                  evaluations: can(user, "trainer_evaluation", "view"),
                  feedback: can(user, "training_feedback", "view"),
                }}
              />
            )}
          </Card>
        )}
      </div>
    </>
  );
}
