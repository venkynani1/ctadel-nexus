import { buttonVariants } from "./ui/button";

export type DocumentLink = { id: string; file_name: string; created_at: Date };

const KIND: Record<string, string> = {
  docx: "Word",
  pdf: "PDF",
  xlsx: "Excel",
  pptx: "PowerPoint",
};

export function Downloads({ files, allowed }: { files: DocumentLink[]; allowed: boolean }) {
  if (!allowed)
    return <p className="text-muted">You do not have permission to download documents.</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f, i) => (
        <a
          key={f.id}
          href={`/documents/${f.id}`}
          className={buttonVariants({ variant: i === 0 ? "primary" : "outline" })}
        >
          Download {KIND[f.file_name.split(".").pop()!] ?? "file"}
        </a>
      ))}
    </div>
  );
}
