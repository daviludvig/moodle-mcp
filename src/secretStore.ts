import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_STORE_PATH = path.join(os.homedir(), "AppData", "Roaming", "moodle-mcp", "token.dat");

// Permite apontar para um arquivo alternativo (usado pelos testes, para nao
// mexer no token real salvo pelo usuario).
function getStorePath(): string {
  return process.env.MOODLE_MCP_TOKEN_STORE ?? DEFAULT_STORE_PATH;
}

// DPAPI (via PowerShell): o token fica criptografado com uma chave amarrada
// a conta do Windows do usuario nesta maquina. O arquivo em disco e inutil
// para qualquer outra conta/maquina, mesmo que vaze.
//
// O Import-Module usa $PSHOME (a pasta de instalacao do proprio engine, que
// nao depende de PSModulePath) para carregar Microsoft.PowerShell.Security
// por caminho absoluto. Isso evita quebrar quando o processo pai e o
// PowerShell Core (pwsh, usado por padrao nos runners do GitHub Actions em
// Windows), que herda um PSModulePath incompativel com o Windows PowerShell
// 5.1 filho e impede o autoload normal do modulo.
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
