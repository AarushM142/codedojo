import { defineConfig } from "vitest/config";
export default defineConfig({
  // The broken apps reject promises nobody handles. That is the bug being taught.
  test: { environment: "jsdom", onUnhandledError: () => false, testTimeout: 60000, include: ["tests/**/*.test.ts"] },
});
