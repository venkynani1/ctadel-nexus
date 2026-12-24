import type { Tx } from "./db";
import type { VendorRow } from "./vendor-workbook";

export type ImportSummary = {
  newVendors: string[];
  updatedVendors: string[];
  newContacts: number;
  updatedContacts: number;
  unchanged: number;
};

/**
 * Adds new vendors and contacts and fills in changed details. Blank cells never erase anything and
 * nothing is removed, so importing the same file twice changes nothing.
 */
export async function importVendors(
  tx: Tx,
  rows: VendorRow[],
  userId: string,
): Promise<ImportSummary> {
  await tx`select pg_advisory_xact_lock(hashtext('nexus.vendor_import'))`;
  const known = new Map<string, string>();
  for (const v of await tx`
    select id, lower(name) as name from vendors
    union all select vendor_id, lower(alias) from vendor_aliases`)
    known.set(v.name, v.id);

  const created = new Set<string>();
  const updated = new Set<string>();
  const summary = { newContacts: 0, updatedContacts: 0, unchanged: 0 };
  for (const r of rows) {
    let changed = false;
    let id = known.get(r.vendor.toLowerCase());
    if (!id) {
      const [v] = await tx`insert into vendors ${tx({
        name: r.vendor,
        website: r.website,
        specializations: r.specializations,
        notes: r.notes,
        created_by: userId,
      })} returning id`;
      id = v.id as string;
      known.set(r.vendor.toLowerCase(), id);
      created.add(r.vendor);
      changed = true;
    } else {
      const extra = await tx`
        select s from unnest(${r.specializations}::text[]) s
        where lower(s) not in (select lower(x) from vendors, unnest(specializations) x where id = ${id})`;
      const touched = await tx`
        update vendors set
          website = coalesce(${r.website}, website),
          notes = coalesce(${r.notes}, notes),
          specializations = specializations || ${extra.map((e) => e.s)}::text[]
        where id = ${id} and (
          (${r.website}::text is not null and website is distinct from ${r.website})
          or (${r.notes}::text is not null and notes is distinct from ${r.notes})
          or ${extra.length > 0})
        returning id`;
      if (touched.length) {
        changed = true;
        if (!created.has(r.vendor)) updated.add(r.vendor);
      }
    }
    if (r.contact) {
      const c = r.contact;
      const [existing] = await tx`
        select id, name, phone, designation, is_primary from vendor_contacts
        where vendor_id = ${id} and lower(email) = ${c.email}`;
      const [primary] = await tx`
        select id from vendor_contacts where vendor_id = ${id} and is_primary and archived_at is null`;
      // The first contact becomes the primary one unless the file or the database says otherwise.
      const makePrimary = c.primary || (!primary && !existing);
      if (makePrimary && primary && primary.id !== existing?.id)
        await tx`update vendor_contacts set is_primary = false where id = ${primary.id}`;
      if (!existing) {
        await tx`insert into vendor_contacts ${tx({
          vendor_id: id,
          name: c.name,
          email: c.email,
          phone: c.phone,
          designation: c.designation,
          is_primary: makePrimary,
        })}`;
        summary.newContacts++;
        changed = true;
      } else if (
        existing.name !== c.name ||
        (c.phone && existing.phone !== c.phone) ||
        (c.designation && existing.designation !== c.designation) ||
        (c.primary && !existing.is_primary)
      ) {
        await tx`update vendor_contacts set name = ${c.name}, phone = coalesce(${c.phone}, phone),
                   designation = coalesce(${c.designation}, designation), is_primary = is_primary or ${c.primary}
                 where id = ${existing.id}`;
        summary.updatedContacts++;
        changed = true;
      }
    }
    if (!changed) summary.unchanged++;
  }
  return { newVendors: [...created], updatedVendors: [...updated], ...summary };
}
