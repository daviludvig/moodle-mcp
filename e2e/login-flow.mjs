// End-to-end check of the browser login and token storage on the OS it runs on, through the
// real MCP server, a real Chromium/Chrome, and the OS's real URL-scheme dispatch.
//
// A local mock plays the Moodle site, modelled on Moodle 4.1's admin/tool/mobile/launch.php:
// require_login() sends logged-out users to a login page, and a logged-in user gets either a
// bare redirect to moodlemcp://token=... or, with confirmed=1, a page with a "launch the app"
// link that JavaScript clicks. A real Moodle can't be used here: it needs a person to type a
// password. The "person" is simulated through Chrome's DevTools protocol, whose clicks count as
// real user input. The browser stays open across scenarios, as it would for a real user.
//
// Scenarios:
//   1. First use, logged out of Moodle: a tool call opens the browser, the user logs in, the token
//      is saved (mode 600 on macOS/Linux), and the call succeeds.
//   2. Token expired while the browser is open and still logged in to Moodle.
//   3. Token expired and the Moodle session expired too: the user logs in again.
//   4. Optional (MOODLE_TEST_TOKEN + MOODLE_REAL_URL): the token that went through the login above
//      works against the real Moodle from this OS (overview, PDF text, attendance, a download).
//
// Needs `npm run build`, and a browser started with --remote-debugging-port=$E2E_CDP_PORT (9222)
// and the user-data-dir $E2E_BROWSER_PROFILE. e2e/linux.Dockerfile and the macOS CI job set this up.

import { createHash } from "node:crypto";
import fs from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TOKEN = process.env.MOODLE_TEST_TOKEN || "e2e-fake-token";
const REAL_URL = process.env.MOODLE_REAL_URL || "";
const PORT = Number(process.env.E2E_MOCK_PORT || 18765);
const CDP = `http://127.0.0.1:${process.env.E2E_CDP_PORT || 9222}`;
const PROFILE = process.env.E2E_BROWSER_PROFILE || path.join(os.tmpdir(), "chromium-e2e");
const TOOL_TIMEOUT_MS = 3 * 60 * 1000;
const site = `http://127.0.0.1:${PORT}`;

// Isolate the token file from any real one on this machine (macOS/Linux still use the default
// ~/.config layout, just under a temporary XDG_CONFIG_HOME). The servers inherit this env.
const configHome = fs.mkdtempSync(path.join(os.tmpdir(), "moodle-mcp-e2e-"));
if (os.platform() === "win32") process.env.MOODLE_MCP_TOKEN_STORE = path.join(configHome, "token.dat");
else process.env.XDG_CONFIG_HOME = configHome;
const { getStorePath, loadToken, saveToken } = await import("../dist/auth/secretStore.js");
const tokenFile = getStorePath();

let failures = 0;
function check(ok, label, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
  return ok;
}

// What the user would otherwise tick on first use: "always allow 127.0.0.1 to open moodlemcp links".
fs.mkdirSync(path.join(PROFILE, "Default"), { recursive: true });
fs.writeFileSync(
  path.join(PROFILE, "Default", "Preferences"),
  JSON.stringify({ protocol_handler: { allowed_origin_protocol_pairs: { [site]: { moodlemcp: true } } } })
);

// --- Mock Moodle ---
const stats = { launches: 0, logins: 0, confirmPages: 0 };
let sessionValid = false; // the browser's Moodle session (cookie-backed in real Moodle)
const fullPage = (inner) =>
  `<!doctype html><html><body style="margin:0">${inner}</body></html>`;
const mock = createServer(async (req, res) => {
  const url = new URL(req.url, site);
  const html = (body) => {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(fullPage(body));
  };
  const loggedIn = sessionValid && /MoodleSession=ok/.test(req.headers.cookie ?? "");

  if (url.pathname === "/admin/tool/mobile/launch.php") {
    stats.launches++;
    if (!loggedIn) {
      // require_login(): to the login page, then back here.
      res.writeHead(303, { Location: `/login/index.php?wantsurl=${encodeURIComponent(url.pathname + url.search)}` });
      return res.end();
    }
    const signature = createHash("md5").update(site + url.searchParams.get("passport")).digest("hex");
    const location = `${url.searchParams.get("urlscheme")}://token=${Buffer.from(`${signature}:::${TOKEN}:::private-e2e`).toString("base64")}`;
    if (url.searchParams.get("confirmed") === "1") {
      stats.confirmPages++;
      return html(
        `<a id="launchapp" href="${location}" style="display:block;position:fixed;inset:0;font-size:32px">Click here if the app does not open automatically.</a>` +
          `<script>window.onload = function() { document.getElementById('launchapp').click(); };</script>`
      );
    }
    res.writeHead(303, { Location: location });
    return res.end();
  }
  if (url.pathname === "/login/index.php") {
    if (req.method === "POST") {
      stats.logins++;
      sessionValid = true;
      res.writeHead(303, { Location: url.searchParams.get("wantsurl") || "/", "Set-Cookie": "MoodleSession=ok; Path=/" });
      return res.end();
    }
    return html(`<form method="post"><button style="position:fixed;inset:0;font-size:32px">Log in</button></form>`);
  }
  if (url.pathname === "/webservice/rest/server.php") {
    res.setHeader("content-type", "application/json");
    let body = ""; // the token must come here, not in the URL, which ends up in server logs
    for await (const chunk of req) body += chunk;
    const params = new URLSearchParams(body);
    if (params.get("wstoken") !== TOKEN) {
      return res.end(JSON.stringify({ exception: "moodle_exception", errorcode: "invalidtoken", message: "Invalid token" }));
    }
    if (params.get("wsfunction") === "core_webservice_get_site_info") {
      return res.end(JSON.stringify({ userid: 7, username: "e2e", fullname: "E2E Student", sitename: "Mock Moodle" }));
    }
    return res.end(JSON.stringify({ exception: "moodle_exception", errorcode: "notmocked", message: "not mocked" }));
  }
  res.writeHead(404).end();
});
await new Promise((resolve) => mock.listen(PORT, "127.0.0.1", resolve));

// --- The simulated person: clicks once on each new Moodle page the browser shows ---
async function cdpClick(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const send = (method, params) =>
    new Promise((resolve) => {
      const myId = ++id;
      ws.addEventListener("message", function onMessage(event) {
        if (JSON.parse(event.data).id === myId) {
          ws.removeEventListener("message", onMessage);
          resolve();
        }
      });
      ws.send(JSON.stringify({ id: myId, method, params }));
    });
  const at = { x: 200, y: 200, button: "left", clickCount: 1 };
  await send("Input.dispatchMouseEvent", { type: "mousePressed", ...at });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at });
  ws.close();
}

function actAsUser() {
  const seen = new Set();
  let active = true;
  const clicks = [];
  (async () => {
    while (active) {
      try {
        const targets = await (await fetch(`${CDP}/json/list`)).json();
        for (const t of targets) {
          const key = `${t.id} ${t.url}`;
          if (t.type !== "page" || !t.url.startsWith(site) || seen.has(key)) continue;
          seen.add(key);
          await new Promise((r) => setTimeout(r, 1000)); // a person takes a moment to read the page
          await cdpClick(t.webSocketDebuggerUrl);
          clicks.push(new URL(t.url).pathname);
        }
      } catch {
        // browser not started yet
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  })();
  return { stop: () => (active = false), clicks };
}

async function withServer(moodleUrl, fn) {
  const client = new Client({ name: "e2e", version: "1" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(ROOT, "dist", "index.js")],
      env: { ...process.env, MOODLE_URL: moodleUrl, MOODLE_TOKEN: "" },
      stderr: "inherit",
    })
  );
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: TOOL_TIMEOUT_MS });
    const text = r.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
    if (r.isError) throw new Error(`${name}: ${text}`);
    return text;
  };
  try {
    return await fn(call);
  } finally {
    await client.close();
  }
}

async function loginScenario(label, setup) {
  setup();
  const before = { ...stats };
  const user = actAsUser();
  try {
    const text = await withServer(site, (call) => call("moodle_whoami"));
    check(text.includes("E2E Student"), `${label}: the tool call logs in through the browser and succeeds`, `user clicked: ${user.clicks.join(", ") || "nothing"}`);
  } finally {
    user.stop();
  }
  check(loadToken() === TOKEN, `${label}: token saved`, tokenFile);
  return { launches: stats.launches - before.launches, logins: stats.logins - before.logins };
}

console.log(`OS: ${os.platform()} ${os.release()} | node ${process.version} | browser: ${process.env.BROWSER || "system default"}`);

try {
  const first = await loginScenario("1. first use, logged out", () => {});
  check(first.logins === 1, "1. first use: went through the Moodle login page once", `logins=${first.logins}`);
  if (os.platform() !== "win32") {
    const mode = fs.statSync(tokenFile).mode & 0o777;
    check(mode === 0o600, "1. first use: token file readable by its owner only", `mode=${mode.toString(8)}`);
  }

  const second = await loginScenario("2. expired token, browser open, still logged in to Moodle", () =>
    saveToken("expired-token")
  );
  check(second.logins === 0, "2. no Moodle login needed (session still valid)", `logins=${second.logins}`);

  const third = await loginScenario("3. expired token, Moodle session expired too", () => {
    saveToken("expired-token");
    sessionValid = false;
  });
  check(third.logins === 1, "3. went through the Moodle login page again", `logins=${third.logins}`);

  if (REAL_URL && process.env.MOODLE_TEST_TOKEN) {
    await withServer(REAL_URL, async (call) => {
      const me = JSON.parse(await call("moodle_whoami"));
      check(Number.isInteger(me.userid), "4. real Moodle: authenticated with the token saved above", me.sitename);

      const overview = JSON.parse(await call("moodle_get_overview", { days: 14 }));
      check(Array.isArray(overview.courses) && overview.courses.length > 0, "4. real Moodle: overview", `${overview.courses.length} current courses`);

      const search = JSON.parse(await call("moodle_search_materials", { query: "plano de ensino", all_courses: true }));
      const pdf = search.materials.find((h) => h.type === "resource" && h.files.some((f) => /\.pdf$/i.test(f.filename ?? "")));
      if (check(Boolean(pdf), "4. real Moodle: search finds a syllabus PDF")) {
        const text = await call("moodle_read_activity", { courseid: pdf.courseid, cmid: pdf.cmid });
        check(/Pages: \d+/.test(text) && text.length > 500, "4. real Moodle: PDF text extracted", text.match(/Pages: \d+/)?.[0]);
      }

      const attendance = await call("moodle_get_attendance");
      check(/sessionscompleted|No Attendance/.test(attendance), "4. real Moodle: attendance summary");

      // Download the current course with the fewest bytes, to keep the run short.
      let smallest = null;
      for (const c of overview.courses) {
        const files = JSON.parse(await call("moodle_get_module_files", { courseid: c.id })).filter((f) => f.moduleType !== "url");
        const bytes = files.reduce((n, f) => n + (f.size ?? 0), 0);
        if (files.length && (!smallest || bytes < smallest.bytes)) smallest = { id: c.id, name: c.name, bytes, count: files.length };
      }
      if (smallest) {
        const folder = path.join(configHome, "download");
        const report = await call("moodle_download_course_files", { courseid: smallest.id, folder });
        const saved = Number(/Saved (\d+) file/.exec(report)?.[1] ?? 0);
        const onDisk = fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((d) => d.isFile()).length;
        check(saved === smallest.count && onDisk === saved, "4. real Moodle: course download", `${saved}/${smallest.count} files of ${smallest.name}`);
      }
    });
  } else {
    console.log("SKIP  4. real Moodle checks (set MOODLE_TEST_TOKEN and MOODLE_REAL_URL)");
  }
} catch (err) {
  check(false, "unexpected error", err.message);
} finally {
  mock.close();
  fs.rmSync(configHome, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
