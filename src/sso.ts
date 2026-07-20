import { execFile, execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getMoodleUrl, getService, getUrlScheme, projectRoot } from "./env.js";
import { saveToken } from "./secretStore.js";

const CALLBACK_PATH = path.join(projectRoot, ".sso-callback.json");
const POLL_INTERVAL_MS = 1000;
const TIMEOUT_MS = 3 * 60 * 1000; // 3 minutos para o usuario logar no navegador

function md5(value: string): string {
  return crypto.createHash("md5").update(value, "ascii").digest("hex");
}

function ensureProtocolRegistered(): void {
  const scheme = getUrlScheme();
  const handlerPath = path.join(projectRoot, "dist", "ssoHandler.js");
  const vbsPath = path.join(projectRoot, "dist", "sso-launcher.vbs");

  // wscript.exe rodando um .vbs que chama WScript.Shell.Run com janela oculta
  // (estilo 0) e o jeito padrao no Windows de disparar um app de console
  // (node.exe) sem piscar uma janela de terminal.
  const vbsContent = [
    'Set objShell = CreateObject("WScript.Shell")',
    `nodePath = "${process.execPath}"`,
    `scriptPath = "${handlerPath}"`,
    "url = WScript.Arguments(0)",
    'objShell.Run """" & nodePath & """ """ & scriptPath & """ """ & url & """", 0, False',
  ].join("\r\n");
  fs.writeFileSync(vbsPath, vbsContent, "utf-8");

  const command = `wscript.exe "${vbsPath}" "%1"`;

  execFileSync("reg", ["add", `HKCU\\Software\\Classes\\${scheme}`, "/ve", "/d", "URL:Moodle MCP Protocol", "/f"]);
  execFileSync("reg", ["add", `HKCU\\Software\\Classes\\${scheme}`, "/v", "URL Protocol", "/d", "", "/f"]);
  execFileSync("reg", [
    "add",
    `HKCU\\Software\\Classes\\${scheme}\\shell\\open\\command`,
    "/ve",
    "/d",
    command,
    "/f",
  ]);
}

function openInBrowser(url: string): void {
  // cmd.exe trata "&" como separador de comandos mesmo dentro de "start",
  // entao a URL precisa escapar "&" como "^&" para chegar inteira ao navegador.
  const escaped = url.replace(/&/g, "^&");
  const child = execFile("cmd", ["/c", "start", "", escaped], { windowsHide: true });
  child.on("error", () => {});
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseCallback(rawUrl: string, scheme: string): { signature: string; token: string; privateToken: string } {
  const prefix = `${scheme}://token=`;
  if (!rawUrl.startsWith(prefix)) {
    throw new Error(`URL de callback inesperada: ${rawUrl}`);
  }
  // O Windows as vezes acrescenta uma "/" ao final da URI do protocolo customizado.
  const encoded = rawUrl.slice(prefix.length).replace(/\/$/, "");
  // O Moodle manda o payload "assinatura:::token:::token_privado" em base64
  // (ver admin/tool/mobile/launch.php: $apptoken = base64_encode($apptoken)).
  const decoded = Buffer.from(encoded, "base64").toString("utf-8");
  const [signature, token, privateToken] = decoded.split(":::");
  if (!signature || !token) {
    throw new Error("URL de callback nao contem um token valido.");
  }
  return { signature, token, privateToken: privateToken ?? "" };
}

export function validateSignature(signature: string, siteUrl: string, passport: string): boolean {
  if (md5(siteUrl + passport) === signature) return true;
  const swapped = siteUrl.includes("https://")
    ? siteUrl.replace("https://", "http://")
    : siteUrl.replace("http://", "https://");
  return md5(swapped + passport) === signature;
}

export async function startBrowserLogin(): Promise<string> {
  if (fs.existsSync(CALLBACK_PATH)) fs.unlinkSync(CALLBACK_PATH);

  ensureProtocolRegistered();

  const siteUrl = getMoodleUrl();
  const passport = String(Math.floor(Math.random() * 1_000_000_000));
  const scheme = getUrlScheme();

  const loginUrl = `${siteUrl}/admin/tool/mobile/launch.php?service=${encodeURIComponent(
    getService()
  )}&passport=${passport}&urlscheme=${scheme}`;

  console.error(`[moodle-mcp] Abrindo navegador para login: ${loginUrl}`);
  openInBrowser(loginUrl);

  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (fs.existsSync(CALLBACK_PATH)) {
      const { rawUrl } = JSON.parse(fs.readFileSync(CALLBACK_PATH, "utf-8"));
      fs.unlinkSync(CALLBACK_PATH);

      const { signature, token } = parseCallback(rawUrl, scheme);
      if (!validateSignature(signature, siteUrl, passport)) {
        throw new Error("Assinatura invalida no retorno do login SSO. Login abortado por seguranca.");
      }

      saveToken(token);
      console.error("[moodle-mcp] Login concluido, token salvo com seguranca.");
      return token;
    }
    await sleep(POLL_INTERVAL_MS);
  }

  throw new Error("Tempo esgotado esperando o login no navegador (3 minutos).");
}
