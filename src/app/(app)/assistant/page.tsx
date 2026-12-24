import type { Metadata } from "next";
import Link from "next/link";
import { AssistantChat } from "@/components/assistant-chat";
import { Card, PageHeader } from "@/components/ui/card";
import { aiStatus } from "@/lib/ai/config";
import { can, requirePermission } from "@/lib/auth";
import { ask } from "./actions";

export const metadata: Metadata = { title: "AI Assistant" };
/** A question can need several lookups, each with its own wait for the AI provider. */
export const maxDuration = 300;

export default async function AssistantPage() {
  const user = await requirePermission("assistant", "view");
  const { connected } = await aiStatus();
  const examples = [
    can(user, "vendors", "view") && "Which vendors have delivered AI training?",
    can(user, "dashboard", "view") && "What were the monthly training totals this year?",
    can(user, "vendor_commercials", "view") &&
      "Which vendor has the lowest hourly rate for Python?",
    can(user, "training_feedback", "view") && "Which completed trainings have no feedback?",
  ].filter((e): e is string => Boolean(e));
  return (
    <>
      <PageHeader
        title="AI Assistant"
        description="Ask about trainings, vendors, feedback and documents."
      />
      {connected ? (
        <AssistantChat ask={ask} examples={examples} />
      ) : (
        <Card>
          <p>
            The assistant needs an AI provider, and none is connected yet.{" "}
            {can(user, "integrations", "manage") ? (
              <Link href="/administration/ai" className="font-bold text-blue-600 hover:underline">
                Connect one in Administration
              </Link>
            ) : (
              "A Super Admin can connect one."
            )}
          </p>
        </Card>
      )}
    </>
  );
}
