import { NextResponse, type NextRequest } from "next/server";
import { appUrl } from "./lib/app-url";
import { sessionCookie } from "./lib/cookies";

/**
 * Sends visitors without a session to the sign-in page and sets a per-request Content Security Policy.
 * This is not the security boundary: pages and actions check permissions themselves.
 */
export function proxy(request: NextRequest) {
  const address = appUrl();
  const nonce = btoa(crypto.randomUUID());
  const isDev = process.env.NODE_ENV === "development";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(address.startsWith("https://") ? ["upgrade-insecure-requests"] : []),
  ].join("; ");

  // Whether the cookie is still good is checked by each page and action, in the database.
  if (!request.cookies.has(sessionCookie(address)) && request.nextUrl.pathname !== "/login")
    return NextResponse.redirect(new URL("/login", request.url));

  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: ["/((?!api/health|api/sync|_next/static|_next/image|icon.svg|.*\\.png$).*)"],
};
