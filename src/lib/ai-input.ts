export type AiInput = {
  text?: string;
  image?: { mediaType: "image/png" | "image/jpeg" | "image/webp"; data: string };
  /** Base64 PDF. Only used when the PDF holds no readable text. */
  pdf?: string;
};
