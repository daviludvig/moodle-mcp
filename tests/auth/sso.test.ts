import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  acceptCallback,
  browserCommand,
  linuxDesktopEntry,
  linuxLauncherScript,
  macHandlerScript,
  openInBrowser,
  registerUrlHandler,
  windowsLauncher,
  writeIfChanged,
} from "../../src/auth/sso.js";
import { CALLBACK_PATH } from "../../src/env.js";

describe.runIf(process.platform === "win32")("windowsLauncher", () => {
  it("runs the handler when the path has spaces and accents, like C:\\Users\\João", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "João Ünï "));
    const out = path.join(dir, "out.txt");
    const handler = path.join(dir, "handler.cjs");
    fs.writeFileSync(handler, `require("fs").writeFileSync(${JSON.stringify(out)}, process.argv[2])`);
    // Same launcher, but waiting for node to finish (it normally returns at once).
    const script = windowsLauncher(process.execPath, handler).toString("utf16le").replace("0, False", "0, True");
    fs.writeFileSync(path.join(dir, "launcher.vbs"), script, "utf16le");
    execFileSync("wscript.exe", ["//B", path.join(dir, "launcher.vbs"), "moodlemcp://token=x"]);
    expect(fs.readFileSync(out, "utf-8")).toBe("moodlemcp://token=x");
    fs.rmSync(dir, { recursive: true });
  }, 20_000);
});

describe("writeIfChanged", () => {
  it("doesn't touch a file that already has the content, which may be in use", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-"));
    const file = path.join(dir, "launcher.vbs");
    writeIfChanged(file, Buffer.from("one"));
    fs.chmodSync(file, 0o444); // writing to it fails, as while it is in use
    expect(() => writeIfChanged(file, Buffer.from("one"))).not.toThrow();
    fs.chmodSync(file, 0o644);
    writeIfChanged(file, Buffer.from("two"));
    expect(fs.readFileSync(file, "utf-8")).toBe("two");
    fs.rmSync(dir, { recursive: true });
  });
});

describe("linuxDesktopEntry", () => {
  it("points the scheme at the launcher without quotes (generic xdg-open keeps them literally)", () => {
    const entry = linuxDesktopEntry("moodlemcp", "/home/ana/.local/share/moodle-mcp/moodlemcp-handler");
    expect(entry).toContain("Exec=/home/ana/.local/share/moodle-mcp/moodlemcp-handler %u");
    expect(entry).toContain("MimeType=x-scheme-handler/moodlemcp;");
    expect(entry).toContain("NoDisplay=true");
  });

  it("quotes and escapes the path only when it has to", () => {
    expect(linuxDesktopEntry("s", "/home/a b/h")).toContain('Exec="/home/a b/h" %u');
    expect(linuxDesktopEntry("s", '/we"ird$path')).toContain('Exec="/we\\"ird\\$path" %u');
  });
});

describe("linuxLauncherScript", () => {
  it("execs node on the handler with the URL, single-quoting paths for sh", () => {
    expect(linuxLauncherScript("/usr/bin/node", "/home/a b/it's/ssoHandler.js")).toBe(
      "#!/bin/sh\nexec '/usr/bin/node' '/home/a b/it'\\''s/ssoHandler.js' \"$1\"\n"
    );
  });
});

describe("browserCommand", () => {
  it("runs a plain command with the URL", () => {
    expect(browserCommand("firefox", "http://x")).toEqual(["firefox", ["http://x"]]);
  });

  it("keeps quoted paths whole and fills %s", () => {
    expect(browserCommand('"C:/Program Files/Edge/msedge.exe" --flag %s --other', "http://x")).toEqual([
      "C:/Program Files/Edge/msedge.exe",
      ["--flag", "http://x", "--other"],
    ]);
  });

  it("keeps arguments that contain colons intact", () => {
    expect(browserCommand("chromium --proxy-server=http://p:8080 %s", "http://x")).toEqual([
      "chromium",
      ["--proxy-server=http://p:8080", "http://x"],
    ]);
  });

  it("appends the URL after other arguments when there is no %s", () => {
    expect(browserCommand("chromium --incognito", "http://x")).toEqual(["chromium", ["--incognito", "http://x"]]);
  });
});

describe("acceptCallback", () => {
  const site = "https://moodle.example.edu";
  const callback = (passport: string) => {
    const signature = createHash("md5").update(site + passport).digest("hex");
    const rawUrl = `moodlemcp://token=${Buffer.from(`${signature}:::the-token:::priv`).toString("base64")}`;
    return JSON.stringify({ rawUrl });
  };

  it("returns the token when the callback is signed for this login", () => {
    expect(acceptCallback(callback("111"), "moodlemcp", site, "111")).toBe("the-token");
  });

  it("rejects a callback from another login (a late duplicate) or a malformed file", () => {
    expect(acceptCallback(callback("111"), "moodlemcp", site, "222")).toBeNull();
    expect(acceptCallback("not json", "moodlemcp", site, "111")).toBeNull();
    expect(acceptCallback(JSON.stringify({ rawUrl: "other://x" }), "moodlemcp", site, "111")).toBeNull();
  });
});

describe("macHandlerScript", () => {
  it("forwards the opened URL to node and the handler, shell-quoted", () => {
    const lines = macHandlerScript("/opt/node", '/Users/x/my "dir"/ssoHandler.js');
    expect(lines[0]).toBe("on open location theURL");
    expect(lines[1]).toBe(
      '  do shell script quoted form of "/opt/node" & " " & quoted form of "/Users/x/my \\"dir\\"/ssoHandler.js" & " " & quoted form of theURL'
    );
    expect(lines[2]).toBe("end open location");
  });
});

// Real OS round trip: register moodlemcp://, open a URL with it, and check
// that dist/auth/ssoHandler.js received it. Needs `npm run build` first and
// changes this user's URL handler, so it only runs when asked (CI sets it).
describe.runIf(process.env.MOODLE_MCP_E2E_HANDLER === "1")("URL handler round trip", () => {
  it("delivers a moodlemcp:// URL to the handler", async () => {
    if (fs.existsSync(CALLBACK_PATH)) fs.unlinkSync(CALLBACK_PATH);
    registerUrlHandler();
    openInBrowser("moodlemcp://token=e2e-check");

    const deadline = Date.now() + 60_000;
    while (!fs.existsSync(CALLBACK_PATH) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 500));
    expect(fs.existsSync(CALLBACK_PATH)).toBe(true);
    const { rawUrl } = JSON.parse(fs.readFileSync(CALLBACK_PATH, "utf-8"));
    fs.unlinkSync(CALLBACK_PATH);
    // Windows appends a trailing slash; parseCallback tolerates it.
    expect(rawUrl.replace(/\/$/, "")).toBe("moodlemcp://token=e2e-check");
  }, 90_000);
});
