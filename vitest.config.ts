import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "html"],
      include: ["src/**/*.ts"],
      exclude: ["src/auth/ssoHandler.ts", "src/cli/login.ts", "src/index.ts"],
    },
  },
});
