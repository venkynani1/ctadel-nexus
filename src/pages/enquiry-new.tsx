import type { PageProps } from "@/client/page";
import { Intake } from "@/components/intake";
import { PageHeader } from "@/components/ui/card";
import { ACCEPTED } from "@/lib/utils";

export const title = "New requirement";

type Data = { accounts: { name: string }[]; ai: { connected: boolean } };

export default function NewRequirement({ data: { accounts, ai } }: PageProps<Data>) {
  return (
    <>
      <PageHeader
        title="New requirement"
        description="Nothing is saved until you confirm the details."
      />
      <Intake accounts={accounts.map((a) => a.name)} accept={ACCEPTED} aiReady={ai.connected} />
    </>
  );
}
