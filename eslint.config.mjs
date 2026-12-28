import hooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import ts from "typescript-eslint";

export default defineConfig([
  globalIgnores([".cloudflare/**", "dist/**", "src/worker/generated/**"]),
  ...ts.configs.recommended,
  hooks.configs.flat.recommended,
]);
