import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CALLBACK_PATH, getMoodleUrl, getService, getUrlScheme, projectRoot, userDir } from "../env.js";
import { parseCallback, validateSignature } from "./ssoProtocol.js";
import { saveToken } from "./secretStore.js";

const POLL_INTERVAL_MS = 1000;
const TIMEOUT_MS = 3 * 60 * 1000; // 3 minutes for the user to log in in the browser

/** Contents of the .vbs that runs the Node handler with the URL. */
export function windowsLauncher(nodePath: string, handlerPath: string): Buffer {
  // wscript.exe running a .vbs that calls WScript.Shell.Run with a hidden
  // window (style 0) is the standard Windows way to launch a console app
  // (node.exe) without flashing a terminal window.
  const vbsContent = [
    'Set objShell = CreateObject("WScript.Shell")',
    `nodePath = "${nodePath}"`,
    `scriptPath = "${handlerPath}"`,
    "url = WScript.Arguments(0)",
    'objShell.Run """" & nodePath & """ """ & scriptPath & """ """ & url & """", 0, False',
  ].join("\r\n");
  // UTF-16 with its byte order mark: wscript reads UTF-8 as ANSI, which breaks paths like C:\Users\João.
  return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(vbsContent, "utf16le")]);
}

/** Leaves an identical file alone: Windows locks the launcher while an earlier login is still using it. */
export function writeIfChanged(file: string, content: Buffer): void {
  if (fs.existsSync(file) && fs.readFileSync(file).equals(content)) return;
  fs.writeFileSync(file, content);
}

function registerWindows(scheme: string, handlerPath: string): void {
  const vbsPath = path.join(userDir, "login-launcher.vbs");
  fs.mkdirSync(userDir, { recursive: true });
  writeIfChanged(vbsPath, windowsLauncher(process.execPath, handlerPath));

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

const LSREGISTER =
  "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";

/** AppleScript applet body: macOS hands moodlemcp:// URLs to "open location". */
export function macHandlerScript(nodePath: string, handlerPath: string): string[] {
  const literal = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  return [
    "on open location theURL",
    `  do shell script quoted form of ${literal(nodePath)} & " " & quoted form of ${literal(handlerPath)} & " " & quoted form of theURL`,
    "end open location",
  ];
}

// A URL scheme on macOS must belong to an app bundle, so build a tiny
// background applet that forwards the URL to the Node handler.
function registerMac(scheme: string, handlerPath: string): void {
  const appDir = path.join(os.homedir(), "Library", "Application Support", "moodle-mcp", "MoodleMCPLogin.app");
  fs.rmSync(appDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(appDir), { recursive: true });
  execFileSync("osacompile", ["-o", appDir, ...macHandlerScript(process.execPath, handlerPath).flatMap((l) => ["-e", l])]);
  const plist = path.join(appDir, "Contents", "Info.plist");
  execFileSync("plutil", ["-replace", "CFBundleIdentifier", "-string", `io.github.moodle-mcp.${scheme}`, plist]);
  execFileSync("plutil", [
    "-replace",
    "CFBundleURLTypes",
    "-json",
    JSON.stringify([{ CFBundleURLName: "Moodle MCP login", CFBundleURLSchemes: [scheme] }]),
    plist,
  ]);
  execFileSync("plutil", ["-replace", "LSUIElement", "-bool", "YES", plist]);
  // Editing Info.plist breaks the applet's signature; Apple Silicon won't run it unsigned.
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", appDir]);
  execFileSync(LSREGISTER, ["-f", appDir]);
}

/** sh launcher that runs the Node handler with the URL; paths are single-quoted for sh. */
export function linuxLauncherScript(nodePath: string, handlerPath: string): string {
  const sq = (v: string) => `'${v.replace(/'/g, "'\\''")}'`;
  return `#!/bin/sh\nexec ${sq(nodePath)} ${sq(handlerPath)} "$1"\n`;
}

/**
 * freedesktop.org entry that hands x-scheme-handler/<scheme> URLs to the launcher.
 * The generic xdg-open takes Exec's first word literally (quotes included), so
 * the path is only quoted when it has to be.
 */
export function linuxDesktopEntry(scheme: string, launcherPath: string): string {
  const exec = /[\s"`$\\]/.test(launcherPath) ? `"${launcherPath.replace(/["`$\\]/g, "\\$&")}"` : launcherPath;
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Moodle MCP login",
    "NoDisplay=true",
    "Terminal=false",
    `Exec=${exec} %u`,
    `MimeType=x-scheme-handler/${scheme};`,
    "",
  ].join("\n");
}

function registerLinux(scheme: string, handlerPath: string): void {
  const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  const launcher = path.join(dataHome, "moodle-mcp", `${scheme}-handler`);
  fs.mkdirSync(path.dirname(launcher), { recursive: true });
  fs.writeFileSync(launcher, linuxLauncherScript(process.execPath, handlerPath), { mode: 0o755 });
  fs.chmodSync(launcher, 0o755);

  const appsDir = path.join(dataHome, "applications");
  const desktopFile = `${scheme}-handler.desktop`;
  fs.mkdirSync(appsDir, { recursive: true });
  fs.writeFileSync(path.join(appsDir, desktopFile), linuxDesktopEntry(scheme, launcher));
  execFileSync("xdg-mime", ["default", desktopFile, `x-scheme-handler/${scheme}`]);
  try {
    execFileSync("update-desktop-database", [appsDir]); // refreshes the cache some desktops read; optional
  } catch {
    // not installed everywhere; mimeapps.list written by xdg-mime is enough for xdg-open
  }
}

/** Points the moodlemcp:// URL scheme at ssoHandler.js for this user (no admin rights needed). */
export function registerUrlHandler(): void {
  const scheme = getUrlScheme();
  const handlerPath = path.join(projectRoot, "dist", "auth", "ssoHandler.js");
  if (process.platform === "win32") registerWindows(scheme, handlerPath);
  else if (process.platform === "darwin") registerMac(scheme, handlerPath);
  else registerLinux(scheme, handlerPath);
}

/**
 * $BROWSER as a command line, as xdg-open, Python and git read it: "quoted" parts kept whole,
 * %s replaced by the URL (appended if absent). Not split as a list: arguments may contain ":".
 */
export function browserCommand(browser: string, url: string): [string, string[]] {
  const parts = [...browser.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
  const args = parts.slice(1).map((p) => p.replace("%s", url));
  if (!parts.slice(1).some((p) => p.includes("%s"))) args.push(url);
  return [parts[0], args];
}

export function openInBrowser(url: string): void {
  let command: string;
  let args: string[];
  if (process.env.BROWSER?.trim()) {
    [command, args] = browserCommand(process.env.BROWSER, url);
  } else if (process.platform === "win32") {
    // cmd.exe treats "&" as a command separator even inside "start", so the
    // URL needs "&" escaped as "^&" to arrive at the browser intact.
    [command, args] = ["cmd", ["/c", "start", "", url.replace(/&/g, "^&")]];
  } else {
    [command, args] = [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  }
  // Detached: on Windows a non-detached child joins Node's kill-on-exit job, so a browser
  // this started would close whenever the MCP server restarts (found by e2e/login-flow.mjs).
  const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", () => {});
  child.unref();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The token from a callback file, or null if it is malformed or signed for another login. */
export function acceptCallback(fileContent: string, scheme: string, siteUrl: string, passport: string): string | null {
  try {
    const { rawUrl } = JSON.parse(fileContent);
    const { signature, token } = parseCallback(rawUrl, scheme);
    return validateSignature(signature, siteUrl, passport) ? token : null;
  } catch {
    return null;
  }
}

export async function startBrowserLogin(): Promise<string> {
  if (fs.existsSync(CALLBACK_PATH)) fs.unlinkSync(CALLBACK_PATH);

  registerUrlHandler();

  const siteUrl = getMoodleUrl();
  const passport = String(Math.floor(Math.random() * 1_000_000_000));
  const scheme = getUrlScheme();

  // confirmed=1: when the user is already logged in, launch.php shows a "click here to launch
  // the app" link instead of a bare redirect. Chromium silently drops a second moodlemcp://
  // redirect that has no click behind it (see e2e/login-flow.mjs), so the bare redirect can
  // leave a blank tab; the link always gives the user something to click.
  const loginUrl = `${siteUrl}/admin/tool/mobile/launch.php?service=${encodeURIComponent(
    getService()
  )}&passport=${passport}&urlscheme=${scheme}&confirmed=1`;

  console.error(`[moodle-mcp] Opening browser to log in: ${loginUrl}`);
  openInBrowser(loginUrl);

  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (fs.existsSync(CALLBACK_PATH)) {
      const accepted = acceptCallback(fs.readFileSync(CALLBACK_PATH, "utf-8"), scheme, siteUrl, passport);
      fs.unlinkSync(CALLBACK_PATH);
      if (accepted) {
        saveToken(accepted);
        console.error("[moodle-mcp] Login complete, token saved securely.");
        return accepted;
      }
      // A late duplicate from an earlier login (the user clicked "launch the app" after it had
      // already opened), or a forged one. Never trusted either way; keep waiting for ours.
      console.error("[moodle-mcp] Ignored a login callback that doesn't belong to this login.");
    }
    await sleep(POLL_INTERVAL_MS);
  }

  throw new Error("Timed out waiting for browser login (3 minutes).");
}
