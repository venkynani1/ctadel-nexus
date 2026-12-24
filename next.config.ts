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
