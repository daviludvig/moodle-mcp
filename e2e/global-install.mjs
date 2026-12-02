// Installs the package the way the README says, globally and from its packed file, and starts it by name.
// `node e2e/global-install.mjs [file.tgz]`: without a file, packs this folder first. Used by CI and by the release.
import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const run = (command) => execSync(command, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();
const file = path.resolve(process.argv[2] ?? run("npm pack --silent").split("\n").pop());
const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
run(`npm install -g "${file}"`);

const server = spawn("moodle-mcp", { shell: true, stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, MOODLE_URL: "https://example.edu" } });
const clientInfo = { name: "global-install", version: "1" };
server.stdin.write(
  JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo } }) + "\n"
);
const answer = await new Promise((resolve) => {
  let out = "";
  const timer = setTimeout(() => resolve(undefined), 30_000);
  server.on("close", () => resolve(undefined));
  server.stdout.on("data", (chunk) => {
    out += chunk;
    if (!out.includes("\n")) return;
    clearTimeout(timer);
    resolve(JSON.parse(out.split("\n")[0]));
  });
});
server.stdin.end();
const got = answer?.result?.serverInfo?.version;
console.log(got === version ? `PASS  moodle-mcp ${got} installed globally and answered` : `FAIL  expected ${version}, got ${got ?? "no answer"}`);
process.exit(got === version ? 0 : 1);
