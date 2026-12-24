import { validDay } from "../dates";
import type { Tx } from "../db";

export const DOCUMENT_KINDS: Record<string, string> = {
  vendor_enquiry: "Vendor enquiry",
  vendor_quotation: "Vendor quotation",
  trainer_profile: "Trainer profile",
  trainer_evaluation: "Trainer evaluation",
  training_feedback: "Feedback report",
  monthly_excel: "Monthly Excel report",
  monthly_powerpoint: "Monthly PowerPoint report",
  annual_excel: "Annual Excel report",
  annual_powerpoint: "Annual PowerPoint report",
  master_workbook: "Master workbook",
};
export const FILE_TYPES: Record<string, string> = {
  docx: "Word",
  xlsx: "Excel",
  pptx: "PowerPoint",
  pdf: "PDF",
  image: "Image",
  email: "Email text",
};
/** The kinds that people add themselves. The others are made by their own module. */
export const UPLOAD_KINDS = ["vendor_quotation", "trainer_profile"] as const;

export type RepositoryItem = {
  source: "document" | "workbook" | "enquiry";
  id: string;
  kind: string;
  name: string;
  file_type: string | null;
  size_bytes: number | null;
  course: string | null;
  account: string | null;
  vendor: string | null;
  trainer: string | null;
  person: string | null;
  created_at: Date;
  archived_at: Date | null;
  evaluation_id: string | null;
  feedback_id: string | null;
  report_year: number | null;
  report_month: number | null;
  copy_url: string | null;
};

export type Filters = {
  q: string;
  kind: string;
  type: string;
  account: string;
  vendor: string;
  person: string;
  from: string;
  to: string;
  archived: boolean;
};

type Params = Record<string, string | string[] | undefined>;

export function readFilters(params: Params): Filters {
  const get = (name: string) => {
    const v = params[name];
    return typeof v === "string" ? v.trim().slice(0, 200) : "";
  };
  return {
    q: get("q").slice(0, 100),
    kind: Object.hasOwn(DOCUMENT_KINDS, get("kind")) ? get("kind") : "",
    type: Object.hasOwn(FILE_TYPES, get("type")) ? get("type") : "",
    account: get("account"),
    vendor: get("vendor"),
    person: get("person"),
    from: validDay(get("from")),
    to: validDay(get("to")),
    archived: get("archived") === "1",
  };
}

/** Row-level security leaves out everything this person may not see. */
export function repositoryItems(tx: Tx, f: Filters, limit: number, offset = 0) {
  const like = `%${f.q.replace(/[\\%_]/g, "\\$&")}%`;
  return tx<RepositoryItem[]>`
    select i.source, i.id, i.kind, i.name, i.file_type, i.size_bytes::int as size_bytes, i.course,
           i.account, i.vendor, i.trainer, person_name(i.created_by) as person, i.created_at,
           i.archived_at, i.evaluation_id, i.feedback_id, i.report_year, i.report_month,
           c.web_url as copy_url
    from repository_items i
    left join file_copies c on c.status = 'saved' and i.id in (c.document_id, c.workbook_version_id)
    where (i.archived_at is not null) = ${f.archived}
      and (${f.kind} = '' or i.kind = ${f.kind})
      and (${f.type} = '' or case ${f.type} when 'email' then i.source = 'enquiry'
             when 'image' then i.file_type in ('png', 'jpg') else i.file_type = ${f.type} end)
      and (${f.account} = '' or i.account = ${f.account})
      and (${f.vendor} = '' or i.vendor = ${f.vendor}
           or (i.source = 'enquiry' and ${f.vendor} = any(string_to_array(i.vendor, ', '))))
      and (${f.person} = '' or person_name(i.created_by) = ${f.person})
      and (${f.from} = '' or i.created_at >= (nullif(${f.from}, '')::date)::timestamp at time zone 'Asia/Kolkata')
      and (${f.to} = '' or i.created_at < (nullif(${f.to}, '')::date + 1)::timestamp at time zone 'Asia/Kolkata')
      and (${f.q} = '' or i.name ilike ${like} or i.course ilike ${like} or i.account ilike ${like}
           or i.vendor ilike ${like} or i.trainer ilike ${like})
    order by i.created_at desc, i.id limit ${limit} offset ${offset}`;
}

/** The values that the filter lists offer: only ones that something in the repository has. */
export async function filterChoices(tx: Tx) {
  const [row] = await tx<{ accounts: string[]; vendors: string[]; people: string[] }[]>`
    with i as materialized (select source, account, vendor, created_by from repository_items)
    select coalesce((select array_agg(distinct account order by account) from i
                     where account is not null), '{}') as accounts,
           coalesce((select array_agg(distinct v order by v)
                     from i, unnest(case source when 'enquiry' then string_to_array(vendor, ', ')
                                    else array[vendor] end) v where v is not null), '{}') as vendors,
           coalesce((select array_agg(distinct n order by n)
                     from (select person_name(created_by) as n from (select distinct created_by from i) p) x
                     where n is not null), '{}') as people`;
  return row;
}

/** The page of the record behind an entry. */
export function recordPage(i: RepositoryItem): string | null {
  if (i.source === "enquiry") return `/vendor-enquiry/emails/${i.id}`;
  if (i.source === "workbook") return `/master-data/${i.id}`;
  if (i.evaluation_id) return `/trainer-evaluation/${i.evaluation_id}`;
  if (i.feedback_id) return `/training-feedback/${i.feedback_id}`;
  if (i.report_year)
    return `/training-reports/review?${i.report_month ? `month=${i.report_month}&` : ""}year=${i.report_year}`;
  return null;
}

export const fileSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
