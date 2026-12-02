import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { GoogleFile } from "./drive.js";

const WAIT_MS = 4 * 60 * 1000; // the user may have to log in to Google first
const POLL_MS = 1000;
const REUSE_MS = 10 * 60 * 1000;

const tryRun = (command: string, args: string[]): string => {
  try {
    return execFileSync(command, args, { encoding: "utf-8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
};

/** Where browsers save downloads. Windows and Linux let people move it. */
export function downloadsFolder(): string {
  let folder = "";
  if (process.platform === "win32") {
    const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders";
    const value = tryRun("reg", ["query", key, "/v", "{374DE290-123F-4564-9164-39C4925E467B}"]);
    folder = (/REG_(?:EXPAND_)?SZ\s+(.+)/.exec(value)?.[1] ?? "").trim().replace(/%([^%]+)%/g, (m, name: string) => process.env[name] ?? m);
  } else if (process.platform === "linux") {
    folder = tryRun("xdg-user-dir", ["DOWNLOAD"]).trim();
  }
  return folder && folder !== os.homedir() && fs.existsSync(folder) ? folder : path.join(os.homedir(), "Downloads");
}

/** The addresses the system noted a file came from: null if none, undefined where it keeps no such note (Linux). */
export function downloadOrigin(file: string): string | null | undefined {
  if (process.platform === "win32") {
    try {
      return fs.readFileSync(`${file}:Zone.Identifier`, "latin1");
    } catch {
      return null;
    }
  }
  if (process.platform === "darwin") {
    const hex = tryRun("xattr", ["-px", "com.apple.metadata:kMDItemWhereFroms", file]).replace(/\s/g, "");
    return hex ? Buffer.from(hex, "hex").toString("latin1") : null;
  }
  return undefined;
}

const fromGoogle = (origin: string) => /https?:\/\/[\w.-]*\.(google|googleusercontent)\.com\//.test(origin);
const unfinished = /\.(crdownload|part|partial|download|opdownload|tmp)$/i;

function filesIn(folder: string): Map<string, { size: number; changed: number }> {
  const files = new Map<string, { size: number; changed: number }>();
  for (const name of fs.readdirSync(folder)) {
    if (unfinished.test(name) || name.startsWith(".")) continue;
    const stat = fs.statSync(path.join(folder, name), { throwIfNoEntry: false });
    if (stat?.isFile() && stat.size > 0) files.set(name, { size: stat.size, changed: stat.mtimeMs });
  }
  return files;
}

async function nextDownload(folder: string, open: () => void, origin: typeof downloadOrigin, waitMs: number, pollMs: number): Promise<string> {
  const before = filesIn(folder);
  open();
  let last = before;
  for (const deadline = Date.now() + waitMs; Date.now() < deadline; ) {
    await new Promise((resolve) => setTimeout(resolve, pollMs));
    const now = filesIn(folder);
    const arrived = [...now].filter(([name, f]) => {
      const old = before.get(name);
      return (!old || old.changed !== f.changed) && last.get(name)?.size === f.size; // finished: same size twice
    });
    last = now;
    const noted = arrived.map(([name]) => ({ file: path.join(folder, name), from: origin(path.join(folder, name)) }));
    // Never read something else the user saved there meanwhile: the system has to say it came from Google.
    const sure = noted.find((f) => f.from && fromGoogle(f.from));
    if (sure) return sure.file;
    // shortcut: Linux doesn't say, so there it is the only new file; read Chromium's "user.xdg.origin.url" mark if Node gets xattrs.
    if (noted.length === 1 && noted[0].from === undefined) return noted[0].file;
  }
  throw new Error(
    "The file wasn't downloaded. The browser was opened for the user to log in to Google and get it: they may not have finished, " +
      "may not have access to it, or their browser saved it outside the Downloads folder. Ask them, then try again."
  );
}

// Only which download is which file, in memory: an app that stops waiting for a slow login finds it on its next call.
const downloads = new Map<string, { file: Promise<string>; started: number }>();

/** Opens the browser on a download and returns the file once it is in the folder. */
export async function waitForDownload(
  id: string,
  folder: string,
  open: () => void,
  { origin = downloadOrigin, waitMs = WAIT_MS, pollMs = POLL_MS } = {}
): Promise<GoogleFile> {
  let current = downloads.get(id);
  if (!current || Date.now() - current.started > REUSE_MS) {
    current = { file: nextDownload(folder, open, origin, waitMs, pollMs), started: Date.now() };
    downloads.set(id, current);
    current.file.catch(() => downloads.delete(id));
  }
  const file = await current.file;
  if (!fs.existsSync(file)) {
    downloads.delete(id);
    throw new Error("The downloaded file is no longer there. Try again.");
  }
  return { name: path.basename(file), contentType: "", bytes: new Uint8Array(fs.readFileSync(file)), savedAt: file };
}
