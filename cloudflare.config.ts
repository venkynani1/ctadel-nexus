import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "ctadel-nexus",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-28",
    // Beside the Neon database in Washington, D.C. Every page asks it several questions.
    placement: { region: "aws:us-east-1" },
    observability: { enabled: true },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      // The values are entered in Cloudflare and never stored here. See docs/deployment-cloudflare.md.
      DATABASE_URL: bindings.secret(),
      APP_URL: bindings.secret(),
      CREDENTIALS_KEY: bindings.secret(),
    },
  }),
});
