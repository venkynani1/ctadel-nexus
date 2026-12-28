import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "ctadel-nexus",
    entrypoint: "./src/worker/index.ts",
    compatibilityDate: "2026-12-28",
    compatibilityFlags: ["nodejs_compat"],
    observability: { enabled: true },
    workersDev: true,
    previewUrls: false,
    // The app itself is static and free without a limit. Only /api runs the Worker.
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    env: {
      // The values are entered in Cloudflare and never stored here. See docs/deployment.md.
      DATABASE_URL: bindings.secret(),
      CREDENTIALS_KEY: bindings.secret(),
      // Points the AI calls at the stand-in of the browser tests. Never set in a real build.
      ...(process.env.NEXUS_TEST_BUILD ? { ANTHROPIC_BASE_URL: bindings.secret() } : {}),
    },
  }),
});
