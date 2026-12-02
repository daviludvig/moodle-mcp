import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const isWindows = () => process.platform === "win32";

// MOODLE_MCP_TOKEN_STORE points to an alternate file (used by tests, so they
// never touch the user's real saved token).
export function getStorePath(): string {
  if (process.env.MOODLE_MCP_TOKEN_STORE) return process.env.MOODLE_MCP_TOKEN_STORE;
  if (isWindows()) return path.join(os.homedir(), "AppData", "Roaming", "moodle-mcp", "token.dat");
  const configHome = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
  return path.join(configHome, "moodle-mcp", "token");
}

/** The Google Calendar login, kept next to the Moodle token and protected the same way. */
export function getGoogleStorePath(): string {
  return `${getStorePath()}.google`;
}

// macOS/Linux: a file only this user can read (mode 600 in a 700 folder), the
// way gh, aws and ssh keep credentials. keytar is archived, and `security
// add-generic-password -w <token>` would expose the token in the process list.
function saveOwnerOnly(storePath: string, token: string): void {
  fs.mkdirSync(path.dirname(storePath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(storePath, token, { encoding: "utf-8", mode: 0o600 });
  fs.chmodSync(storePath, 0o600); // mode above only applies when the file is created
}

// DPAPI (via PowerShell): the token is encrypted with a key tied to the
// Windows account on this machine. The file on disk is useless to any
// other account or machine, even if it leaks.
//
// Import-Module uses $PSHOME (the engine's own install folder, which does
// not depend on PSModulePath) to load Microsoft.PowerShell.Security by
// absolute path. This avoids breaking when the parent process is PowerShell
// Core (pwsh, the default shell on GitHub Actions Windows runners), which
// inherits a PSModulePath incompatible with the child Windows PowerShell
// 5.1 process and blocks normal module autoloading.
const IMPORT_SECURITY_MODULE =
  'Import-Module "$PSHOME\\Modules\\Microsoft.PowerShell.Security\\Microsoft.PowerShell.Security.psd1" -Force; ';

const ENCRYPT_SCRIPT =
  IMPORT_SECURITY_MODULE +
  "$token = [Console]::In.ReadLine(); " +
  "$secure = ConvertTo-SecureString -String $token -AsPlainText -Force; " +
  "ConvertFrom-SecureString -SecureString $secure";

const DECRYPT_SCRIPT =
  IMPORT_SECURITY_MODULE +
  "$enc = [Console]::In.ReadLine(); " +
  "$secure = ConvertTo-SecureString -String $enc; " +
  "$bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure); " +
  "[System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)";

export function saveToken(token: string, storePath = getStorePath()): void {
  if (!isWindows()) return saveOwnerOnly(storePath, token);
  const encrypted = execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", ENCRYPT_SCRIPT],
    { input: token + "\n", encoding: "utf-8", windowsHide: true }
  ).trim();

  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  fs.writeFileSync(storePath, encrypted, "utf-8");
}

export function clearToken(): void {
  const storePath = getStorePath();
  if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
}

export function loadToken(storePath = getStorePath()): string | null {
  if (!fs.existsSync(storePath)) return null;
  const encrypted = fs.readFileSync(storePath, "utf-8").trim();
  if (!encrypted) return null;
  if (!isWindows()) return encrypted;

  try {
    const token = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", DECRYPT_SCRIPT],
      { input: encrypted + "\n", encoding: "utf-8", windowsHide: true }
    ).trim();
    return token || null;
  } catch {
    return null;
  }
}
