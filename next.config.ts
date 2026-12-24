import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The Word masters and fonts are read from disk, so they must ship with the server code.
  outputFileTracingIncludes: { "/**": ["./templates/**/*"] },
  // Uploads go up to 4 MB, plus the form around them. Vercel stops at 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4.4mb" }, proxyClientMaxBodySize: "4.4mb" },
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          // Browsers ignore this over plain http, so it does not get in the way of local work.
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
