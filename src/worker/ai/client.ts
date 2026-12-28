import { z } from "zod";

export type AiInput = {
  text?: string;
  /** Base64 of an image, or of a PDF that holds no readable text. */
  file?: {
    type: "image/png" | "image/jpeg" | "image/webp" | "application/pdf";
    base64: Uint8Array;
  };
};

export type AiConfig = {
  provider: "anthropic" | "compatible";
  model: string;
  baseUrl: string | null;
};
export type AiConnection = AiConfig & { apiKey: string; anthropicUrl?: string };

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

/** The schema as the Claude API takes it: closed objects, and no limits it does not support. */
function strict(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strict);
  if (!node || typeof node !== "object") return node;
  const kept = Object.entries(node).filter(
    ([k]) => !/^(\$schema|minimum|maximum|minLength|maxLength|exclusiveM.*)$/.test(k),
  );
  const out = Object.fromEntries(kept.map(([k, v]) => [k, strict(v)]));
  return out.type === "object" ? { ...out, additionalProperties: false } : out;
}

const HERE = "@@FILE@@";
/** Puts the file into the request as it arrived. Turning 5 MB into text and back would take most of
 * the processor time a request may use. */
function withFile(request: object, file: AiInput["file"]) {
  const text = JSON.stringify(request);
  if (!file) return text;
  const at = text.lastIndexOf(HERE);
  return new Blob([
    text.slice(0, at),
    file.base64 as Uint8Array<ArrayBuffer>,
    text.slice(at + HERE.length),
  ]);
}

type Answer = { stop_reason?: string; content?: { type: string; text?: string }[] };

/** One request to the Claude API. The official package would double the size of the server code. */
async function askAnthropic<T extends z.ZodType>(
  { apiKey, model, anthropicUrl }: AiConnection,
  system: string,
  input: AiInput,
  schema: T,
  timeout: number,
): Promise<z.infer<T>> {
  const content: unknown[] = [];
  if (input.file)
    content.push({
      type: input.file.type === "application/pdf" ? "document" : "image",
      source: { type: "base64", media_type: input.file.type, data: HERE },
    });
  content.push({ type: "text", text: input.text ?? "Extract the details from the attached file." });
  // Haiku has no server-side fallback model.
  const fallback = !model.includes("haiku");
  const request = {
    method: "POST",
    redirect: "error" as const, // Never carry the key to another address.
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
      "anthropic-version": "2026-10-21",
      ...(fallback && { "anthropic-beta": "server-side-fallback-2026-07-01" }),
    },
    body: withFile(
      {
        model,
        max_tokens: 16_000,
        system,
        messages: [{ role: "user", content }],
        output_config: {
          effort: "medium",
          format: { type: "json_schema", schema: strict(z.toJSONSchema(schema)) },
        },
        ...(fallback && { fallbacks: "default" }),
      },
      input.file,
    ),
  };
  const send = () =>
    fetch(`${anthropicUrl ?? "https://api.anthropic.com"}/v1/messages?beta=true`, {
      ...request,
      signal: AbortSignal.timeout(timeout),
    }).catch(() => null);
  let response = await send();
  // Once more when the provider is busy for a moment.
  if (!response || response.status === 429 || response.status >= 500) {
    await response?.body?.cancel();
    await new Promise((r) => setTimeout(r, 1000));
    response = await send();
  }
  if (!response) throw new AiError("The AI provider did not answer in time. Try again.");
  if (response.status === 401 || response.status === 403)
    throw new AiError("The AI provider rejected the key. A Super Admin can replace it.");
  if (response.status === 404)
    throw new AiError("The AI provider does not offer this model. Check the model name.");
  if (response.status === 429)
    throw new AiError("The AI provider is busy or its limit is used up. Try again shortly.");
  if (!response.ok) {
    console.error("ai request failed", response.status, response.headers.get("request-id"));
    throw new AiError("The AI provider could not process this request.");
  }
  const answer = (await response.json().catch(() => null)) as Answer | null;
  if (answer?.stop_reason !== "end_turn")
    throw new AiError("The AI could not complete this. Try again.");
  const text = (answer.content ?? []).flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return readObject(text, schema);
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
  if (input.file?.type === "application/pdf")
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
      body: withFile(
        {
          model,
          messages: [
            { role: "system", content: system },
            {
              role: "user",
              content: input.file
                ? [
                    {
                      type: "image_url",
                      image_url: { url: `data:${input.file.type};base64,${HERE}` },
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
        },
        input.file,
      ),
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
