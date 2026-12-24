import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { AiConnection } from "./config";

export type AiInput = {
  text?: string;
  image?: { mediaType: "image/png" | "image/jpeg" | "image/webp"; data: string };
  /** Base64 PDF. Only used when the PDF holds no readable text. */
  pdf?: string;
};

/** A failure with a message that is safe and useful to show. */
export class AiError extends Error {}

const TIMEOUT = 90_000;

/** One request whose answer must match the schema. */
export async function askForObject<T extends z.ZodType>(
  connection: AiConnection,
  {
    system,
    input,
    schema,
    name,
    timeout = TIMEOUT,
  }: { system: string; input: AiInput; schema: T; name: string; timeout?: number },
): Promise<z.infer<T>> {
  return connection.provider === "anthropic"
    ? askAnthropic(connection, system, input, schema, timeout)
    : askCompatible(connection, system, input, schema, name, timeout);
}

async function askAnthropic<T extends z.ZodType>(
  { apiKey, model }: AiConnection,
  system: string,
  input: AiInput,
  schema: T,
  timeout: number,
): Promise<z.infer<T>> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (input.pdf)
    content.push({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: input.pdf },
    });
  if (input.image)
    content.push({
      type: "image",
      source: { type: "base64", media_type: input.image.mediaType, data: input.image.data },
    });
  content.push({ type: "text", text: input.text ?? "Extract the details from the attached file." });

  try {
    const client = new Anthropic({ apiKey, timeout, maxRetries: 1 });
    // Haiku has no server-side fallback model.
    const fallback = model.includes("haiku")
      ? {}
      : { betas: ["server-side-fallback-2026-07-01" as const], fallbacks: "default" as const };
    const response = await client.beta.messages.create({
      model,
      max_tokens: 16_000,
      system,
      messages: [{ role: "user", content }],
      output_config: { effort: "medium", format: zodOutputFormat(schema) },
      ...fallback,
    });
    if (response.stop_reason !== "end_turn")
      throw new AiError("The AI could not complete this. Try again.");
    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return readObject(text, schema);
  } catch (error) {
    if (error instanceof AiError) throw error;
    if (
      error instanceof Anthropic.AuthenticationError ||
      error instanceof Anthropic.PermissionDeniedError
    )
      throw new AiError("The AI provider rejected the key. A Super Admin can replace it.");
    if (error instanceof Anthropic.NotFoundError)
      throw new AiError("The AI provider does not offer this model. Check the model name.");
    if (error instanceof Anthropic.RateLimitError)
      throw new AiError("The AI provider is busy or its limit is used up. Try again shortly.");
    if (error instanceof Anthropic.APIConnectionError)
      throw new AiError("The AI provider did not answer in time. Try again.");
    if (error instanceof Anthropic.APIError) {
      console.error("ai request failed", error.status, error.requestID);
      throw new AiError("The AI provider could not process this request.");
    }
    throw error;
  }
}

/** Any service with an OpenAI-style chat completions endpoint and JSON schema output. */
async function askCompatible<T extends z.ZodType>(
  { apiKey, model, baseUrl }: AiConnection,
  system: string,
  input: AiInput,
  schema: T,
  name: string,
  timeout: number,
): Promise<z.infer<T>> {
  if (input.pdf)
    throw new AiError(
      "This PDF is a scan and the current AI provider reads only images and text. Upload a screenshot of the page instead.",
    );
  const text = input.text ?? "Extract the details from the attached image.";
  let response: Response;
  try {
    response = await fetch(`${baseUrl!.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      redirect: "error", // Never carry the key to another address.
      signal: AbortSignal.timeout(timeout),
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: input.image
              ? [
                  {
                    type: "image_url",
                    image_url: { url: `data:${input.image.mediaType};base64,${input.image.data}` },
                  },
                  { type: "text", text },
                ]
              : text,
          },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { name, strict: true, schema: z.toJSONSchema(schema) },
        },
      }),
    });
  } catch {
    throw new AiError("The AI provider did not answer. Check the address, then try again.");
  }
  if (response.status === 401 || response.status === 403)
    throw new AiError("The AI provider rejected the key. A Super Admin can replace it.");
  if (response.status === 404)
    throw new AiError("The AI provider does not offer this model or address. Check both.");
  if (response.status === 429)
    throw new AiError("The AI provider is busy or its limit is used up. Try again shortly.");
  if (!response.ok) {
    console.error("ai request failed", response.status);
    throw new AiError(
      "The AI provider could not process this request. The model may not support structured output or images.",
    );
  }
  const body = (await response.json().catch(() => null)) as {
    choices?: { message?: { content?: string | null } }[];
  } | null;
  return readObject(body?.choices?.[0]?.message?.content ?? "", schema);
}

export function readObject<T extends z.ZodType>(text: string, schema: T): z.infer<T> {
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    throw new AiError("The AI returned an unusable answer. Try again.");
  }
}
