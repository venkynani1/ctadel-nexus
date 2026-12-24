import type { Metadata } from "next";
import { AiFields } from "@/components/ai-fields";
import { Badge, Card, CardTitle } from "@/components/ui/card";
import { ActionForm } from "@/components/ui/form";
import { aiStatus } from "@/lib/ai/config";
import { can, requirePermission } from "@/lib/auth";
import { formatDateTime } from "@/lib/utils";
import { disconnectAi, saveAi, testAi } from "./actions";

export const metadata: Metadata = { title: "AI provider" };
export const maxDuration = 120;

export default async function AiSettings() {
  const user = await requirePermission("integrations", "view");
  const ai = await aiStatus();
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
              action={testAi}
              submit="Test connection"
              pendingLabel="Testing…"
              variant="outline"
            />
            <ActionForm
              action={disconnectAi}
              submit="Disconnect"
              pendingLabel="Disconnecting…"
              variant="danger"
            />
          </div>
        )}
        <p className="mt-4 text-muted">
          Requirement text and files that people choose to read with AI are sent to this provider,
          which may charge for each request. The AI Assistant also sends the question, the names of
          accounts and vendors, and the records it needs for an answer. These can include trainer
          names, scores and vendor rates, if the person asking may see them.
        </p>
      </Card>
      {manage && (
        <Card>
          <CardTitle className="mb-4">
            {ai.connected ? "Change the connection" : "Connect a provider"}
          </CardTitle>
          <ActionForm action={saveAi} submit="Test and save" pendingLabel="Testing…">
            <AiFields config={ai.config} hint={ai.hint} />
          </ActionForm>
        </Card>
      )}
    </div>
  );
}
