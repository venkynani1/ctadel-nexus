/** The address people open. On Vercel it is the project's production address unless APP_URL is set. */
export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return host ? `https://${host}` : "";
}
