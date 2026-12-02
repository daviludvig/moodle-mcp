import os from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// Login files go here, not in the package's folder, which belongs to root after `sudo npm install -g`.
// Only from the home folder: the browser runs the login handler without the server's environment.
export const userDir = path.join(
  os.homedir(),
  ...{ win32: ["AppData", "Roaming"], darwin: ["Library", "Application Support"] }[process.platform as string] ?? [".local", "share"],
  "moodle-mcp"
);

/** Where the login handler leaves the answer for the server waiting for it. */
export const CALLBACK_PATH = path.join(userDir, "login-callback.json");

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Environment variable ${name} is not set`);
  }
  return value;
}

/** The site's base address, also from one copied from the browser while on the login or dashboard page. */
export function getMoodleUrl(): string {
  const url = requireEnv("MOODLE_URL").trim();
  return (/^https?:\/\//i.test(url) ? url : `https://${url}`).replace(/(\/(login|my|course|index\.php)\b.*|[?#].*|\/+)$/, "").replace(/\/+$/, "");
}

export function getService(): string {
  return process.env.MOODLE_SERVICE ?? "moodle_mobile_app";
}

export function getUrlScheme(): string {
  return process.env.MOODLE_MCP_URLSCHEME ?? "moodlemcp";
}
