import fs from "node:fs";
import { CALLBACK_PATH, userDir } from "../env.js";

const rawUrl = process.argv[2];

if (rawUrl) {
  fs.mkdirSync(userDir, { recursive: true });
  // Owner-only: it holds the token until the server reads it.
  fs.writeFileSync(CALLBACK_PATH, JSON.stringify({ rawUrl, receivedAt: Date.now() }, null, 2), { mode: 0o600 });
}
