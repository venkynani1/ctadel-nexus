import { Link } from "@/client/router";
import { buttonVariants } from "./ui/button";
import { inputClass } from "./ui/form-styles";

export function SearchBox({
  q,
  label,
  placeholder,
}: {
  q: string;
  label: string;
  placeholder: string;
}) {
  return (
    <form className="flex min-w-64 flex-1 gap-2">
      <label className="max-w-md flex-1">
        <span className="sr-only">{label}</span>
        <input name="q" defaultValue={q} placeholder={placeholder} className={inputClass} />
      </label>
      <button className={buttonVariants({ variant: "outline" })}>Search</button>
    </form>
  );
}

export function Pager({
  path,
  q,
  page,
  more,
  params,
}: {
  path: string;
  q: string;
  page: number;
  more: boolean;
  /** Other filters to keep. */
  params?: Record<string, string>;
}) {
  const link = (p: number) =>
    `${path}?${new URLSearchParams({ ...params, ...(q && { q }), page: String(p) })}`;
  return (
    <div className="mt-4 flex gap-4">
      {page > 1 && (
        <Link className="text-blue-600 hover:underline" href={link(page - 1)}>
          Previous page
        </Link>
      )}
      {more && (
        <Link className="text-blue-600 hover:underline" href={link(page + 1)}>
          Next page
        </Link>
      )}
    </div>
  );
}
