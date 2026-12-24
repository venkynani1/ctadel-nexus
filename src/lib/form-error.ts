/** Turns expected database refusals into form messages. Anything else is a fault and is rethrown. */
export function databaseMessage(error: unknown, duplicate = "This already exists."): string {
  const e = error as { code?: string; message?: string };
  if (e.code === "23505") return duplicate;
  if (e.code === "42501" || e.code === "P0001")
    return !e.message || /row-level security|permission denied/.test(e.message)
      ? "You do not have permission to do this."
      : `${e.message}.`;
  throw error;
}
