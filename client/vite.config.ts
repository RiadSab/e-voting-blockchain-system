import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  worker: { format: "es" },
  // Without the workers here, their first use in development reloads the page.
  optimizeDeps: { entries: ["index.html", "src/crypto/vote.worker.ts", "src/verify/verify.worker.ts"] },
  test: { environment: "jsdom", restoreMocks: true },
});
