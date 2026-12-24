import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmailEditor, ReplyToggle } from "@/components/email-editor";
import { Card, CardTitle, PageHeader } from "@/components/ui/card";
import { can, requirePermission } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Vendor emails" };

export default async function EnquiryEmails({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("vendor_enquiry", "view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { enquiry, recipients } = await withUser(user.id, async (tx) => ({
    enquiry: (
      await tx`select e.*, r.course_title from vendor_enquiries e
               join training_requirements r on r.id = e.requirement_id where e.id = ${id}`
    )[0],
    // Left joins: someone without vendor access still sees that a recipient exists.
    recipients: await tx`
      select x.*, c.name, c.email, v.name as vendor from enquiry_recipients x
      left join vendor_contacts c on c.id = x.contact_id left join vendors v on v.id = c.vendor_id
      where x.enquiry_id = ${id} order by lower(v.name), lower(c.name)`,
  }));
  if (!enquiry) notFound();
  const editable = can(user, "vendor_enquiry", "edit");
  const group = enquiry.mode === "group";
  const sentAt = recipients.find((r) => r.marked_sent_at)?.marked_sent_at as Date | undefined;

  return (
    <>
      <PageHeader
        title={group ? "Group email" : "Individual emails"}
        description="Copy these into Outlook and send them, then mark them as sent here."
      />
      <p className="mb-5">
        <Link
          href={`/vendor-enquiry/${enquiry.requirement_id}`}
          className="text-blue-600 hover:underline"
        >
          Back to {enquiry.course_title}
        </Link>
      </p>
      <div className="space-y-5">
        {group ? (
          <>
            <Card>
              <EmailEditor
                enquiryId={id}
                recipientId={null}
                address={{
                  label: "BCC",
                  value: recipients
                    .map((r) => r.email)
                    .filter(Boolean)
                    .join("; "),
                }}
                subject={enquiry.subject}
                body={enquiry.body}
                sentAt={sentAt ? formatDateTime(sentAt) : null}
                editable={editable}
              />
            </Card>
            {sentAt && (
              <Card>
                <CardTitle className="mb-3">Replies</CardTitle>
                <ul className="divide-y divide-line">
                  {recipients.map((r) => (
                    <li
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                    >
                      <span>
                        <span className="font-bold">{r.vendor ?? "Vendor"}</span>, {r.name}
                      </span>
                      <ReplyToggle
                        enquiryId={id}
                        recipientId={r.id}
                        vendor={r.vendor ?? ""}
                        replied={Boolean(r.replied_at)}
                        editable={editable}
                      />
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </>
        ) : (
          recipients.map((r) => (
            <Card key={r.id}>
              <CardTitle className="mb-3">{r.vendor ?? "Vendor"}</CardTitle>
              <EmailEditor
                enquiryId={id}
                recipientId={r.id}
                address={{ label: "To", value: r.email ?? "" }}
                subject={r.subject}
                body={r.body}
                sentAt={r.marked_sent_at ? formatDateTime(r.marked_sent_at) : null}
                editable={editable}
              />
              {r.marked_sent_at && (
                <div className="mt-3">
                  <ReplyToggle
                    enquiryId={id}
                    recipientId={r.id}
                    vendor={r.vendor ?? ""}
                    replied={Boolean(r.replied_at)}
                    editable={editable}
                  />
                </div>
              )}
            </Card>
          ))
        )}
      </div>
    </>
  );
}
