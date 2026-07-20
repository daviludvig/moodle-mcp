import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_STORE_PATH = path.join(os.homedir(), "AppData", "Roaming", "moodle-mcp", "token.dat");

// Allows pointing to an alternate file (used by tests, so they never touch
// the user's real saved token).
export function getStorePath(): string {
  return process.env.MOODLE_MCP_TOKEN_STORE ?? DEFAULT_STORE_PATH;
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

export function saveToken(token: string): void {
  const encrypted = execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", ENCRYPT_SCRIPT],
    { input: token + "\n", encoding: "utf-8", windowsHide: true }
  ).trim();

  const storePath = getStorePath();
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  fs.writeFileSync(storePath, encrypted, "utf-8");
}

export function clearToken(): void {
  const storePath = getStorePath();
  if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
}

export function loadToken(): string | null {
  const storePath = getStorePath();
  if (!fs.existsSync(storePath)) return null;
  const encrypted = fs.readFileSync(storePath, "utf-8").trim();
  if (!encrypted) return null;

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
