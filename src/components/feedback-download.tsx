import { useState } from "react";
import { post, type Answer } from "@/client/api";
import { makeFeedback } from "@/client/files";
import type { ImportedComment, TypedComments } from "@/lib/feedback";
import { CommentsField } from "./comments-field";
import { DownloadForm } from "./download-form";
import { Field } from "./ui/form";
import type { Batch } from "./upload-comments";

/** Comments, a name and the two downloads. The fields before them say which training it is. */
export function FeedbackDownload({
  aiReady,
  preparedBy,
  batch = null,
  typed = null,
  imported = [],
  children,
}: {
  aiReady: boolean;
  preparedBy: string;
  batch?: Batch | null;
  typed?: TypedComments | null;
  imported?: ImportedComment[];
  children: React.ReactNode;
}) {
  // What this page knows to be saved. Text that someone else saved since is never overwritten.
  const [saved, setSaved] = useState(typed ?? { comments: "", version: 0 });
  async function save(comments: string) {
    if (!batch || comments === saved.comments) return;
    const answer = await post<Answer>(
      "do/save-comments",
      new URLSearchParams({ id: batch.id, comments, version: String(saved.version) }),
    );
    if (answer.error) throw new Error(answer.error);
    setSaved({ comments, version: answer.version as number });
  }
  return (
    <DownloadForm
      make={async (form) => {
        await save(String(form.comments ?? ""));
        return makeFeedback(form);
      }}
      files={[
        { format: "docx", label: "Download Word" },
        { format: "pdf", label: "Download PDF" },
      ]}
    >
      {children}
      <CommentsField
        aiReady={aiReady}
        batch={batch}
        imported={imported}
        saved={saved.comments}
        save={save}
      />
      <Field
        label="Prepared by"
        name="prepared_by"
        defaultValue={preparedBy}
        maxLength={120}
        required
      />
    </DownloadForm>
  );
}
