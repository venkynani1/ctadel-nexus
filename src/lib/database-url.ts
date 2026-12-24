/**
 * Neon's connection string asks only for encryption. Outside this computer the server's
 * certificate must be checked too, so that nothing in between can pose as the database.
 */
export function databaseUrl(raw: string) {
  const url = new URL(raw);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    url.searchParams.set("sslmode", "verify-full");
  return url.toString();
}
