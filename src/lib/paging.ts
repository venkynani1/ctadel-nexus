export const PAGE = 50;

/** Reads the search text and page number from the address, with a safe pattern for ILIKE. */
export function listParams(params: Record<string, string | undefined>) {
  const q = (params.q ?? "").trim().slice(0, 100);
  const page = Math.max(1, Math.min(1000, Number.parseInt(params.page ?? "", 10) || 1));
  return { q, page, like: `%${q.replace(/[\\%_]/g, "\\$&")}%`, offset: (page - 1) * PAGE };
}
