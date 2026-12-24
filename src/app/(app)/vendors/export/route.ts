import { can, getCurrentUser } from "@/lib/auth";
import { withUser } from "@/lib/db";
import { buildVendorWorkbook } from "@/lib/vendor-workbook";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Sign in first.", { status: 401 });
  const template = new URL(request.url).searchParams.has("template");
  if (!can(user, "vendors", template ? "manage" : "export"))
    return new Response("You do not have permission to export vendors.", { status: 403 });

  const rows = template
    ? []
    : await withUser(user.id, async (tx) => {
        const found = await tx`
          select v.name, v.website, array_to_string(v.specializations, ', ') as specializations, v.notes,
                 c.name as contact, c.email, c.phone, c.designation, c.is_primary
          from vendors v left join vendor_contacts c on c.vendor_id = v.id and c.archived_at is null
          where v.archived_at is null
          order by lower(v.name), c.is_primary desc nulls last, lower(c.name)`;
        await tx`select write_audit('vendor_export', 'vendors', null, ${tx.json({ rows: found.length })})`;
        return found.map((r) => [
          r.name,
          r.website,
          r.specializations,
          r.notes,
          r.contact,
          r.email,
          r.phone,
          r.designation,
          r.email ? (r.is_primary ? "Yes" : "No") : null,
        ]);
      });
  const name = template ? "CTaDel_Vendor_Template.xlsx" : "CTaDel_Vendors.xlsx";
  return new Response(new Uint8Array(await buildVendorWorkbook(rows)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
