import { DocumentError } from "@/lib/documents/error";
import { evaluationDocx } from "@/lib/documents/evaluation";
import { sendFile } from "@/lib/documents/send";
import { readEvaluation } from "@/lib/evaluation";

export const POST = (request: Request) =>
  sendFile(request, ["trainer_evaluation", "create"], async (_, form) => {
    const read = readEvaluation(form);
    if ("error" in read) throw new DocumentError(read.error);
    return evaluationDocx(read.data);
  });
