import { Card } from "./card";

/** A full-width list in a card that scrolls sideways on a phone. */
export function ListTable({
  caption,
  head,
  children,
}: {
  caption: string;
  head: string[];
  children: React.ReactNode;
}) {
  return (
    <Card className="relative overflow-x-auto p-0">
      <table className="w-full min-w-2xl text-left">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-navy-800 text-white">
          <tr>
            {head.map((h, i) => (
              <th key={i} className="px-4 py-3">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </Card>
  );
}

export const rowClass = "border-t border-line align-top";
export const cellClass = "px-4 py-3";
