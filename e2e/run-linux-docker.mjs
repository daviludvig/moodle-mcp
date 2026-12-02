// `npm run e2e:linux`: builds e2e/linux.Dockerfile and runs e2e/login-flow.mjs in it twice: as a
// bare X session (generic xdg-open) and as GNOME (xdg-open hands off to gio).
// If this machine already has a saved Moodle token and a MOODLE_URL (.env), the first run also
// checks the real Moodle from Linux with it. The token goes through the environment, never the
// command line, and only lives in the throwaway container.
import { execFileSync, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
config({ path: path.join(ROOT, ".env"), quiet: true });

let token = "";
try {
  const { loadToken } = await import("../dist/auth/secretStore.js");
  token = loadToken() ?? "";
} catch {
  // not built yet, or no token store on this machine: mock-only run
}
const realUrl = token ? (process.env.MOODLE_URL ?? "") : "";
console.log(realUrl ? `Real Moodle checks: ${realUrl}` : "No saved token or MOODLE_URL: mock-only checks.");

execFileSync("docker", ["build", "-f", "e2e/linux.Dockerfile", "-t", "moodle-mcp-e2e-linux", "."], { cwd: ROOT, stdio: "inherit" });

let failed = false;
for (const [desktop, withReal] of [["", true], ["GNOME", false]]) {
  console.log(`\n=== Linux, desktop: ${desktop || "none (generic xdg-open)"} ===`);
  const run = spawnSync(
    "docker",
    ["run", "--rm", "--init", "-e", "MOODLE_TEST_TOKEN", "-e", "MOODLE_REAL_URL", "-e", "XDG_CURRENT_DESKTOP", "moodle-mcp-e2e-linux"],
    {
      cwd: ROOT,
      stdio: "inherit",
      env: {
        ...process.env,
        MOODLE_TEST_TOKEN: withReal ? token : "",
        MOODLE_REAL_URL: withReal ? realUrl : "",
        XDG_CURRENT_DESKTOP: desktop,
      },
    }
  );
  if (run.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
