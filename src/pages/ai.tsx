import type { PageProps } from "@/client/page";
import { AiFields } from "@/components/ai-fields";
import { Badge, Card, CardTitle } from "@/components/ui/card";
import { ActionForm } from "@/components/ui/form";
import { can } from "@/lib/modules";
import { formatDateTime } from "@/lib/utils";
import { action } from "@/client/api";
import type { AiConfig } from "@/worker/ai/client";

export const title = "AI provider";

export type AiStatus = {
  connected: boolean;
  config: AiConfig | null;
  hint: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
};

export default function AiSettings({ data: { ai }, user }: PageProps<{ ai: AiStatus }>) {
  const manage = can(user, "integrations", "manage");
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Card>
        <CardTitle className="mb-3">Status</CardTitle>
        <p className="mb-3">
          <Badge tone={ai.connected ? "good" : "neutral"}>
            {ai.connected ? "Connected" : "Not connected"}
          </Badge>
        </p>
        {ai.connected && (
          <dl className="mb-4 space-y-2">
            {[
              [
                "Provider",
                ai.config!.provider === "anthropic" ? "Anthropic Claude" : ai.config!.baseUrl,
              ],
              ["Model", ai.config!.model],
              ["Key", `Ends in ${ai.hint}`],
              [
                "Last successful test",
                ai.lastSuccessAt ? formatDateTime(ai.lastSuccessAt) : "None",
              ],
              ...(ai.lastError ? [["Last problem", ai.lastError]] : []),
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-sm text-muted">{k}</dt>
                <dd className="break-words">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {manage && ai.connected && (
          <div className="flex flex-wrap items-start gap-3">
            <ActionForm
              action={action("test-ai")}
              submit="Test connection"
              pendingLabel="Testing…"
              variant="outline"
            />
            <ActionForm
              action={action("disconnect-ai")}
              submit="Disconnect"
              pendingLabel="Disconnecting…"
              variant="danger"
            />
          </div>
        )}
        <p className="mt-4 text-muted">
          AI reads vendor requirements, tidies feedback comments, and finds trainings that were
          entered twice. For that it sends the text or file you chose, or the title, account,
          trainer, vendor and dates of rows that look alike. The provider may charge for each
          request. Everything else works without AI.
        </p>
      </Card>
      {manage && (
        <Card>
          <CardTitle className="mb-4">
            {ai.connected ? "Change the connection" : "Connect a provider"}
          </CardTitle>
          <ActionForm action={action("save-ai")} submit="Test and save" pendingLabel="Testing…">
            <AiFields config={ai.config} hint={ai.hint} />
          </ActionForm>
        </Card>
      )}
    </div>
  );
}
