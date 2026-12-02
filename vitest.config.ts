import { defineConfig } from "vitest/config";

// 80% gate only on the files that are actually business logic. The ~30
// files under src/tools/ are thin wrappers around callMoodleFunction that
// mostly just forward Moodle's JSON response — mocking the Moodle API to
// hit a coverage number there has near-zero signal value (this project
// verifies those against a real Moodle account instead, see CONTRIBUTING.md).
// They're still measured and reported, just not gated.
const LOGIC_FILE_THRESHOLD = { statements: 80, branches: 80, functions: 80, lines: 80 };

export default defineConfig({
  test: {
    // The Windows token store starts PowerShell for each read and write, slow on a cold CI machine.
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "html"],
      include: ["src/**/*.ts"],
      exclude: ["src/auth/ssoHandler.ts", "src/cli/login.ts", "src/index.ts"],
      thresholds: {
        "src/env.ts": LOGIC_FILE_THRESHOLD,
        "src/moodle/client.ts": LOGIC_FILE_THRESHOLD,
        "src/moodle/params.ts": LOGIC_FILE_THRESHOLD,
        "src/moodle/text.ts": LOGIC_FILE_THRESHOLD,
        "src/auth/secretStore.ts": LOGIC_FILE_THRESHOLD,
        "src/auth/ssoProtocol.ts": LOGIC_FILE_THRESHOLD,
      },
    },
  },
});
