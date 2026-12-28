import type { FormState } from "@/lib/utils";
import { navigate } from "./router";

/** A refusal or fault, in words that can be shown. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
const OFFLINE = "The app could not be reached. Check your connection and try again.";

async function call(path: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(`/api/${path}`, { redirect: "error", ...init }).catch(() => {
    throw new ApiError(OFFLINE, 0);
  });
  if (response.ok) return response;
  const { error } = (await response.json().catch(() => ({}))) as { error?: string };
  throw new ApiError(
    error ??
      (response.status === 429
        ? "The app has reached its free limit for today. It works again after 5:30 in the morning."
        : "This did not work. Try again."),
    response.status,
  );
}
type Query = Record<string, string | number | null | undefined>;
const query = (q: Query = {}) => {
  const given = Object.entries(q).filter(([, v]) => v !== null && v !== undefined);
  return given.length ? `?${new URLSearchParams(given.map(([k, v]) => [k, String(v)]))}` : "";
};

export const get = async <T>(path: string, q?: Query): Promise<T> =>
  (await call(path + query(q))).json();
export const getBytes = async (path: string, q?: Query) =>
  new Uint8Array(await (await call(path + query(q))).arrayBuffer());
export const post = async <T>(
  path: string,
  body: URLSearchParams | string,
  q?: Query,
): Promise<T> =>
  (
    await call(path + query(q), {
      method: "POST",
      headers: {
        "x-nexus": "1",
        "content-type":
          typeof body === "string" ? "text/plain" : "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    })
  ).json();

/** Where a refusal leads: signing in, choosing a password, or the page that explains access. */
export function follow(error: unknown): boolean {
  const status = error instanceof ApiError ? error.status : 0;
  const to = { 401: "/login", 428: "/change-password", 403: "/no-access" }[status];
  if (to) navigate(to, { replace: true });
  return Boolean(to);
}

let onChange = () => {};
/** The page on screen loads its data again after anything was saved. */
export const whenChanged = (refresh: () => void) => void (onChange = refresh);
export const refresh = () => onChange();

export type Answer = {
  error?: string;
  success?: string;
  redirect?: string;
  [key: string]: unknown;
};
/** Shows what the server answered: goes where it says, or loads the page's data again. */
export function settle(answer: Answer): FormState {
  if (answer.redirect) navigate(answer.redirect);
  else if (!answer.error) refresh();
  return answer.error || answer.success
    ? { error: answer.error, success: answer.success }
    : undefined;
}
export async function safely(work: () => Promise<FormState>): Promise<FormState> {
  try {
    return await work();
  } catch (error) {
    if (follow(error)) return undefined;
    return {
      error:
        error instanceof Error && error.message ? error.message : "This did not work. Try again.",
    };
  }
}

export function fields(data: FormData, extra: Record<string, string> = {}) {
  const form = new URLSearchParams(extra);
  for (const [name, value] of data) if (typeof value === "string") form.append(name, value);
  return form;
}
/** A form action that sends its fields to one action of the server. */
export const action =
  (name: string, extra: Record<string, string> = {}) =>
  (_: FormState, data: FormData): Promise<FormState> =>
    safely(async () => settle(await post<Answer>(`do/${name}`, fields(data, extra))));
