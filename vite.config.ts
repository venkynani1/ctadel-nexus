import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";

// Used only for Cloudflare. `next build` and `next dev` do not read this file.
export default defineConfig({
  resolve: {
    alias: {
      "@/lib/platform": fileURLToPath(new URL("./src/lib/platform.workers.ts", import.meta.url)),
    },
  },
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
});
