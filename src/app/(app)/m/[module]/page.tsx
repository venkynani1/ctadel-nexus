import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Badge, Card, PageHeader } from "@/components/ui/card";
import { requirePermission } from "@/lib/auth";
import { MODULES } from "@/lib/modules";

type Props = { params: Promise<{ module: string }> };
const find = async (params: Props["params"]) => {
  const { module: slug } = await params;
  return MODULES.find((m) => m.phase && m.href === `/m/${slug}`);
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await find(params))?.name ?? "Not found" };
}

/** Holds the place of a module that a later development phase delivers. */
export default async function PlannedModule({ params }: Props) {
  const def = await find(params);
  if (!def) notFound();
  await requirePermission(def.area, "view");
  return (
    <>
      <PageHeader title={def.name} />
      <Card className="max-w-2xl space-y-3">
        <Badge>Arrives in Phase {def.phase}</Badge>
        <p className="text-lg">{def.summary}</p>
        <p className="text-muted">
          This module is not built yet, so there is nothing to use here today.
        </p>
      </Card>
    </>
  );
}
