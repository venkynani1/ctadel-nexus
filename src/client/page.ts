import type { CurrentUser } from "@/lib/modules";

/** What every page gets: its data, who is looking, and the address. */
export type PageProps<Data = Record<string, never>> = {
  data: Data;
  user: CurrentUser;
  /** The ID in the address, on pages about one record. */
  id: string;
  search: Record<string, string | undefined>;
};
