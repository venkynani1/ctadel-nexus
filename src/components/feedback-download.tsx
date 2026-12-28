import { makeFeedback } from "@/client/files";
import { CommentsField } from "./comments-field";
import { DownloadForm } from "./download-form";
import { Field } from "./ui/form";

/** Comments, a name and the two downloads. The fields before them say which training it is. */
export function FeedbackDownload({
  aiReady,
  preparedBy,
  children,
}: {
  aiReady: boolean;
  preparedBy: string;
  children: React.ReactNode;
}) {
  return (
    <DownloadForm
      make={makeFeedback}
      files={[
        { format: "docx", label: "Download Word" },
        { format: "pdf", label: "Download PDF" },
      ]}
    >
      {children}
      <CommentsField aiReady={aiReady} />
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
