import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Each database test file makes its own throwaway database, so they can run side by side.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
