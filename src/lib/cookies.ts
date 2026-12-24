/** Cookies that browser scripts can never read. */
export function cookieOptions(appUrl: string) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: appUrl.startsWith("https://"),
    path: "/",
  };
}

/** On https the prefix makes browsers refuse a copy set by another site or subdomain. */
export const sessionCookie = (appUrl: string) =>
  appUrl.startsWith("https://") ? "__Host-nexus-session" : "nexus-session";
