import type { heavy } from "./heavy";

type Heavy = typeof heavy;
type Waiting = { resolve: (v: unknown) => void; reject: (e: Error) => void };

let worker: Worker | undefined;
let next = 0;
const waiting = new Map<number, Waiting>();

/** Something went wrong in the background, in words that can be shown. */
export class WorkError extends Error {}

function start() {
  worker = new Worker(new URL("./heavy.worker.ts", import.meta.url), { type: "module" });
  worker.addEventListener("message", ({ data }) => {
    const { resolve, reject } = waiting.get(data.id)!;
    waiting.delete(data.id);
    if (!data.error) return resolve(data.value);
    if (!data.error.shown) console.error(data.error.name, data.error.message);
    reject(new WorkError(data.error.shown ? data.error.message : "This did not work. Try again."));
  });
  worker.addEventListener("error", () => {
    for (const { reject } of waiting.values())
      reject(new WorkError("This did not work. Load the page again and try once more."));
    waiting.clear();
    worker = undefined;
  });
  return worker;
}

/** Does one piece of heavy work outside the page's own thread. */
export function inBackground<K extends keyof Heavy>(
  name: K,
  ...args: Parameters<Heavy[K]>
): Promise<Awaited<ReturnType<Heavy[K]>>> {
  const id = next++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve: resolve as (v: unknown) => void, reject });
    (worker ?? start()).postMessage({ id, name, args });
  });
}
