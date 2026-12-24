import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Badge, Card, CardTitle, EmptyState, PageHeader } from "@/components/ui/card";
import { ActionForm, Field, SelectField, TextAreaField } from "@/components/ui/form";
import { VendorForm } from "@/components/vendor-form";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { DOCUMENT_KINDS, UPLOAD_KINDS } from "@/lib/documents/repository";
import { formatDate } from "@/lib/enquiry-email";
import { formatMoney } from "@/lib/utils";
import { addQuotation, saveContact, saveTrainer, updateVendor } from "../actions";

export const metadata: Metadata = { title: "Vendor" };

export default async function VendorPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("vendors", "view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const seesRates = can(user, "vendor_commercials", "view");
  const seesEvaluations = can(user, "trainer_evaluation", "view");
  const seesFeedback = can(user, "training_feedback", "view");

  const d = await withUser(user.id, async (tx) => ({
    vendor: (await tx`select * from vendors where id = ${id}`)[0],
    contacts: await tx`select * from vendor_contacts where vendor_id = ${id}
                       order by archived_at nulls first, is_primary desc, lower(name)`,
    trainers: await tx`select t.* from trainers t join vendor_trainers v on v.trainer_id = t.id
                       where v.vendor_id = ${id} and t.archived_at is null order by lower(t.full_name)`,
    quotations: seesRates
      ? await tx`select *, quoted_on::text as quoted from vendor_quotations
                 where vendor_id = ${id} and archived_at is null order by quoted_on desc nulls last, created_at desc`
      : [],
    engagements: await tx`
      select b.id, b.course_title, b.start_date::text as start, b.end_date::text as finish, s.label as status,
             a.name as account
      from training_batches b left join training_statuses s on s.key = b.status_key
      left join account_names a on a.id = b.account_id
      where b.vendor_id = ${id} and b.archived_at is null order by b.start_date desc nulls last limit 50`,
    enquiries: await tx`
      select e.id, e.created_at, r.course_title, bool_or(x.marked_sent_at is not null) as sent,
             bool_or(x.replied_at is not null) as replied
      from vendor_enquiries e join training_requirements r on r.id = e.requirement_id
      join enquiry_recipients x on x.enquiry_id = e.id join vendor_contacts c on c.id = x.contact_id
      where c.vendor_id = ${id} group by e.id, r.course_title order by e.created_at desc limit 20`,
    evaluations: seesEvaluations
      ? await tx`select id, course_title, trainer_name, evaluated_on::text as day, decision
                 from trainer_evaluations where vendor_id = ${id} order by evaluated_on desc limit 50`
      : [],
    files: can(user, "documents", "view")
      ? await tx`select id, name, kind, file_type, created_at from repository_items
                 where source = 'document' and archived_at is null and kind = any(${[...UPLOAD_KINDS]})
                   and id in (select id from documents where vendor_id = ${id})
                 order by created_at desc limit 50`
      : [],
    mayAddFiles: (
      await tx`select may_add_document('vendor_quotation') or may_add_document('trainer_profile') as yes`
    )[0].yes as boolean,
    feedback: seesFeedback
      ? await tx`select f.id, f.course_title, f.trainer_name, f.score_trainer, f.score_overall
                 from training_feedback f join training_batches b on b.id = f.batch_id
                 where b.vendor_id = ${id} order by f.created_at desc limit 50`
      : [],
  }));
  if (!d.vendor) notFound();
  const v = d.vendor;
  const canCreate = can(user, "vendors", "create");
  const canEdit = can(user, "vendors", "edit");
  const active = d.contacts.filter((c) => !c.archived_at);

  return (
    <>
      <PageHeader title={v.name} description={v.specializations.join(", ") || undefined} />
      {v.archived_at && (
        <p className="mb-5 rounded-lg bg-warn-tint px-4 py-3 text-warn">This vendor is archived.</p>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle className="mb-3">Contacts</CardTitle>
          {d.contacts.length === 0 && (
            <EmptyState>Add a contact to include this vendor in enquiries.</EmptyState>
          )}
          <ul className="divide-y divide-line">
            {d.contacts.map((c) => (
              <li key={c.id} className="py-3">
                <p>
                  <span className="font-bold">{c.name}</span>{" "}
                  {c.archived_at ? (
                    <Badge tone="warn">Archived</Badge>
                  ) : (
                    c.is_primary && <Badge>Primary</Badge>
                  )}
                </p>
                <p className="break-words text-muted">
                  {[c.designation, c.email, c.phone].filter(Boolean).join(" · ")}
                </p>
                {canEdit && (
                  <Expand label="Edit contact" name={c.name}>
                    <ContactForm vendorId={id} contact={c} />
                  </Expand>
                )}
              </li>
            ))}
          </ul>
          {canCreate && (
            <Expand label="Add a contact">
              <ContactForm vendorId={id} first={active.length === 0} />
            </Expand>
          )}
        </Card>

        <Card>
          <CardTitle className="mb-3">Trainers</CardTitle>
          {d.trainers.length === 0 && <EmptyState>No trainer profiles yet.</EmptyState>}
          <ul className="divide-y divide-line">
            {d.trainers.map((t) => (
              <li key={t.id} className="py-3">
                <p className="font-bold">{t.full_name}</p>
                {t.email && <p className="text-muted">{t.email}</p>}
                {t.profile_summary && (
                  <p className="mt-1 whitespace-pre-line">{t.profile_summary}</p>
                )}
                {canEdit && (
                  <Expand label="Edit trainer" name={t.full_name}>
                    <TrainerForm vendorId={id} trainer={t} />
                  </Expand>
                )}
              </li>
            ))}
          </ul>
          {canCreate && (
            <Expand label="Add a trainer">
              <TrainerForm vendorId={id} />
            </Expand>
          )}
        </Card>

        {seesRates && (
          <Card className="lg:col-span-2">
            <CardTitle className="mb-3">Quotations</CardTitle>
            {d.quotations.length === 0 ? (
              <EmptyState>No quotations recorded yet.</EmptyState>
            ) : (
              <Table head={["Course", "Quoted on", "Per hour", "Lab cost", "Total", "Notes"]}>
                {d.quotations.map((q) => (
                  <tr key={q.id} className="border-t border-line align-top">
                    <td className="py-2 pr-4">{q.course_title}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {q.quoted ? formatDate(q.quoted) : "Not recorded"}
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {formatMoney(q.rate_per_hour, q.currency)}
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {formatMoney(q.lab_cost, q.currency)}
                    </td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {formatMoney(q.total_cost, q.currency)}
                    </td>
                    <td className="py-2">{q.notes}</td>
                  </tr>
                ))}
              </Table>
            )}
            {can(user, "vendor_commercials", "create") && (
              <Expand label="Add a quotation">
                <ActionForm
                  action={addQuotation.bind(null, id)}
                  submit="Save quotation"
                  pendingLabel="Saving…"
                  resetOnSuccess
                  className="max-w-3xl"
                >
                  <Field label="Course" name="course_title" maxLength={300} required />
                  <div className="grid gap-4 sm:grid-cols-3">
                    <SelectField label="Currency" name="currency" defaultValue="INR">
                      <option>INR</option>
                      <option>USD</option>
                    </SelectField>
                    <Field label="Rate per hour" name="rate_per_hour" inputMode="decimal" />
                    <Field label="Lab cost" name="lab_cost" inputMode="decimal" />
                    <Field label="Total cost" name="total_cost" inputMode="decimal" />
                    <Field label="Quoted on" name="quoted_on" type="date" />
                  </div>
                  <TextAreaField label="Quotation notes" name="notes" />
                </ActionForm>
              </Expand>
            )}
          </Card>
        )}

        <Card>
          <CardTitle className="mb-3">Previous trainings</CardTitle>
          {d.engagements.length === 0 ? (
            <EmptyState>No training by this vendor is recorded yet.</EmptyState>
          ) : (
            <ul className="divide-y divide-line">
              {d.engagements.map((e) => (
                <li key={e.id} className="py-2">
                  <span className="font-bold">{e.course_title}</span>
                  <span className="block text-sm text-muted">
                    {[e.account, e.start && formatDate(e.start), e.status]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {can(user, "documents", "view") && (
          <Card>
            <CardTitle className="mb-3">Quotation and profile files</CardTitle>
            {d.files.length === 0 ? (
              <EmptyState>No files from this vendor yet.</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {d.files.map((f) => (
                  <li key={f.id} className="py-2 break-words">
                    {can(user, "documents", "export") ? (
                      <a href={`/documents/${f.id}`} className="text-blue-600 hover:underline">
                        {f.name}
                      </a>
                    ) : (
                      f.name
                    )}
                    <span className="block text-sm text-muted">{DOCUMENT_KINDS[f.kind]}</span>
                  </li>
                ))}
              </ul>
            )}
            {d.mayAddFiles && (
              <p className="mt-3">
                <a
                  href={`/documents/new?vendor=${id}`}
                  className="font-bold text-blue-600 hover:underline"
                >
                  Add a file
                </a>
              </p>
            )}
          </Card>
        )}

        {can(user, "vendor_enquiry", "view") && (
          <Card>
            <CardTitle className="mb-3">Enquiries</CardTitle>
            {d.enquiries.length === 0 ? (
              <EmptyState>No enquiry has been sent to this vendor yet.</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {d.enquiries.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-3 py-2">
                    <a
                      href={`/vendor-enquiry/emails/${e.id}`}
                      className="text-blue-600 hover:underline"
                    >
                      {e.course_title}
                    </a>
                    <Badge tone={e.replied ? "good" : "neutral"}>
                      {e.replied ? "Replied" : e.sent ? "Sent" : "Draft"}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {seesEvaluations && d.evaluations.length > 0 && (
          <Card>
            <CardTitle className="mb-3">Trainer evaluations</CardTitle>
            <ul className="divide-y divide-line">
              {d.evaluations.map((e) => (
                <li key={e.id} className="py-2">
                  <span className="font-bold">{e.trainer_name}</span>, {e.course_title}
                  <span className="block text-sm text-muted capitalize">
                    {formatDate(e.day)} · {e.decision ?? "no decision yet"}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {seesFeedback && d.feedback.length > 0 && (
          <Card>
            <CardTitle className="mb-3">Training feedback</CardTitle>
            <ul className="divide-y divide-line">
              {d.feedback.map((f) => (
                <li key={f.id} className="py-2">
                  <span className="font-bold">{f.course_title}</span>
                  <span className="block text-sm text-muted">
                    {f.trainer_name ?? "Trainer not recorded"} · trainer{" "}
                    {f.score_trainer ?? "not rated"}, overall {f.score_overall ?? "not rated"}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Card className="lg:col-span-2">
          <CardTitle className="mb-4">Vendor details</CardTitle>
          {canEdit ? (
            <div className="max-w-2xl">
              <VendorForm action={updateVendor.bind(null, id)} vendor={v as never} />
            </div>
          ) : (
            <>
              {v.website && (
                <a
                  href={v.website}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 hover:underline"
                >
                  {v.website}
                </a>
              )}
              <p className="whitespace-pre-line">
                {v.notes ?? (v.website ? "" : "No further details.")}
              </p>
            </>
          )}
        </Card>
      </div>
    </>
  );
}

function Expand({
  label,
  name,
  children,
}: {
  label: string;
  name?: string;
  children: React.ReactNode;
}) {
  return (
    <details className="mt-3">
      <summary className="cursor-pointer font-bold text-blue-600">
        {label}
        {name && <span className="sr-only"> {name}</span>}
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-2xl text-left">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} className="pr-4 pb-2">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

function ContactForm({
  vendorId,
  contact,
  first,
}: {
  vendorId: string;
  contact?: Row;
  first?: boolean;
}) {
  return (
    <ActionForm
      action={saveContact.bind(null, vendorId, contact?.id ?? null)}
      submit="Save contact"
      pendingLabel="Saving…"
      resetOnSuccess={!contact}
    >
      <Field
        label="Contact name"
        name="name"
        defaultValue={contact?.name}
        maxLength={200}
        required
      />
      <Field
        label="Contact email"
        name="email"
        type="email"
        defaultValue={contact?.email}
        required
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone" name="phone" defaultValue={contact?.phone ?? ""} maxLength={50} />
        <Field
          label="Designation"
          name="designation"
          defaultValue={contact?.designation ?? ""}
          maxLength={200}
        />
      </div>
      {!first && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="primary"
            defaultChecked={contact?.is_primary}
            className="size-5 accent-blue-600"
          />
          Primary contact
        </label>
      )}
      {contact && (
        <SelectField
          label="Contact status"
          name="status"
          defaultValue={contact.archived_at ? "archived" : "active"}
        >
          <option value="active">Active</option>
          <option value="archived">Archived, no longer emailed</option>
        </SelectField>
      )}
    </ActionForm>
  );
}

function TrainerForm({ vendorId, trainer }: { vendorId: string; trainer?: Row }) {
  return (
    <ActionForm
      action={saveTrainer.bind(null, vendorId, trainer?.id ?? null)}
      submit="Save trainer"
      pendingLabel="Saving…"
      resetOnSuccess={!trainer}
    >
      <Field
        label="Trainer name"
        name="full_name"
        defaultValue={trainer?.full_name}
        maxLength={200}
        required
      />
      <Field label="Trainer email" name="email" type="email" defaultValue={trainer?.email ?? ""} />
      <TextAreaField
        label="Profile"
        name="profile_summary"
        rows={5}
        defaultValue={trainer?.profile_summary ?? ""}
        hint="Experience, skills and certifications, from the profile the vendor shared."
      />
    </ActionForm>
  );
}
