import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const CALLBACK_PATH = path.join(projectRoot, ".sso-callback.json");

const rawUrl = process.argv[2];

if (rawUrl) {
  fs.writeFileSync(CALLBACK_PATH, JSON.stringify({ rawUrl, receivedAt: Date.now() }, null, 2), "utf-8");
}
