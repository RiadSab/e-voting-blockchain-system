import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores(["dist", "src/vendor"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: { globals: globals.browser },
  },
  {
    // Voting must stay anonymous: nothing here may reach a login token.
    files: ["src/pages/VotePage.tsx", "src/pages/VerifyPage.tsx", "src/verify/**", "src/crypto/**", "src/api/{http,catalog,relay,members,chain}.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: ["**/auth/*", "**/api/server"] }],
    },
  },
]);
