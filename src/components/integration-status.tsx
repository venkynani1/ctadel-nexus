import { Badge } from "./ui/card";
import type { IntegrationStatus } from "@/lib/microsoft/app";
import { formatDateTime } from "@/lib/utils";

const STATUS = {
  connected: ["Connected", "good"],
  error: ["Sign in again", "bad"],
  not_connected: ["Not connected", "neutral"],
} as const;

export function StatusBadge({ status }: { status: IntegrationStatus["status"] }) {
  const [text, tone] = STATUS[status];
  return <Badge tone={tone}>{text}</Badge>;
}

export function Facts({ facts }: { facts: [string, React.ReactNode][] }) {
  return (
    <dl className="space-y-2">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt className="text-sm text-muted">{label}</dt>
          <dd className="break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Account, permissions and the last contact, as Microsoft reported them. */
export function ConnectionFacts({ i }: { i: IntegrationStatus }) {
  const scopes = String(i.config.scopes ?? "")
    .split(" ")
    .map((s) => s.split("/").pop()!)
    .filter((s) => s.includes("."))
    .join(", ");
  return (
    <>
      <Facts
        facts={[
          ["Account", i.account_label ?? "None"],
          ...(scopes ? [["Permissions", scopes] as [string, string]] : []),
          ["Last success", i.last_success_at ? formatDateTime(i.last_success_at) : "None yet"],
        ]}
      />
      <Problem text={i.last_error} />
    </>
  );
}

export function Problem({ text }: { text: string | null }) {
  return text ? (
    <p className="mt-3 rounded-lg bg-bad-tint px-3 py-2 break-words text-bad">{text}</p>
  ) : null;
}
