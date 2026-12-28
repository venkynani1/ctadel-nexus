/** Where master files come from. The app loads them over its signed-in connection, tests from disk. */
let load: ((name: string) => Promise<Uint8Array>) | undefined;
const cache = new Map<string, Promise<Uint8Array>>();

export function templatesFrom(source: typeof load) {
  load = source;
  cache.clear();
}
export function readTemplate(name: string): Promise<Uint8Array> {
  if (!load) throw new Error("templatesFrom() was not called");
  const found = cache.get(name) ?? load(name);
  cache.set(name, found);
  // A failed download must not stay.
  found.catch(() => cache.delete(name));
  return found;
}
