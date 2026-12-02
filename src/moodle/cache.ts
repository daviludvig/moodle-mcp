import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Extracted file text and forum replies, so a second search only downloads what changed.
// Owner-only: on Linux the temp folder is shared between users.
const CACHE_DIR = path.join(os.tmpdir(), "moodle-mcp", "cache");

/** `compute()`'s result, saved under `key`; callers put a modification time in the key. */
export async function cached<T>(key: string, compute: () => Promise<T>): Promise<T> {
  const file = path.join(CACHE_DIR, `${createHash("sha256").update(key).digest("hex")}.json`);
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8")) as T;
  } catch {
    // not cached yet (or unreadable): compute it
  }
  const value = await compute();
  fs.mkdirSync(CACHE_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
  return value;
}

export function clearCache(): void {
  fs.rmSync(CACHE_DIR, { recursive: true, force: true });
}
