# Contributing

## Setup

```bash
git clone https://github.com/daviludvig/moodle-mcp.git
cd moodle-mcp
npm install
npm run build
cp .env.example .env   # set MOODLE_URL
npm run login          # optional: the server also opens the login on its own
```

Point your MCP client at the local build with
`claude mcp add moodle -s user -- node "C:\path\to\moodle-mcp\dist\index.js"`. The
`.env` file in the project root is read at startup. To poke at the tools
directly, use the [MCP Inspector](https://github.com/modelcontextprotocol/inspector):
`npx @modelcontextprotocol/inspector node dist/index.js`.

Optional `.env` overrides: `MOODLE_SERVICE` (default `moodle_mobile_app`),
`MOODLE_TOKEN` (skip the browser login with a token you already have), and
`MOODLE_USERNAME`/`MOODLE_PASSWORD` (direct `login/token.php` login, only for
sites without SSO).

## How the login works

Most Moodle integrations POST a username and password to `login/token.php`.
That breaks as soon as an institution puts CAS, SAML or gov.br in front of
Moodle. This project drives the same "login via browser" handshake the
official Moodle mobile app uses for SSO sites instead:

1. [`startBrowserLogin`](src/auth/sso.ts) registers a `moodlemcp://` URL handler
   for the current user (see below) and opens
   `{MOODLE_URL}/admin/tool/mobile/launch.php?service=...&passport=...&urlscheme=moodlemcp`.
2. The user logs in normally. Moodle redirects to
   `moodlemcp://token=<base64 of signature:::token:::privateToken>`.
3. The OS runs [`ssoHandler.ts`](src/auth/ssoHandler.ts), which drops the URL in
   a callback file that `startBrowserLogin` is polling for.
4. `signature` is checked as `md5(siteUrl + passport)`, as the official app
   does, and the token is saved by [`secretStore.ts`](src/auth/secretStore.ts).

[`client.ts`](src/moodle/client.ts) starts this flow on its own when no token
is saved, and again when Moodle answers `invalidtoken`. Concurrent tool calls
share a single login.

## Project structure

```
src/
  auth/          Browser SSO login, token store, per-OS URL handler
  moodle/        REST client (auth, retry, timeout, file download), param serializer, HTML-to-text
  tools/core/    Account/course-level tools (courses + files, grades, assignments, calendar, ...)
  tools/activities/  One file per Moodle activity type (forums, quizzes, wiki, ...)
  prompts.ts     Guided workflows (MCP prompts) that chain tools for common requests
  cli/login.ts   `npm run login`
  index.ts       Server instructions (request -> tool map) and tool/prompt registration
tests/           Mirrors src/
```

## Platform-specific code

Only [`src/auth/`](src/auth) differs per OS:

| | URL handler for `moodlemcp://` | Opens the browser with | Token store |
|---|---|---|---|
| Windows | `HKCU\Software\Classes\moodlemcp` + a VBScript launcher (no console flash) | `cmd /c start` | DPAPI-encrypted file |
| macOS | A tiny AppleScript applet (`osacompile`) with `CFBundleURLTypes`, ad-hoc signed and registered with `lsregister` | `open` | File with permissions 600 |
| Linux | `~/.local/share/applications/moodlemcp-handler.desktop` + `xdg-mime default` | `xdg-open` | File with permissions 600 |

## Testing on every OS

CI runs three layers on Windows, macOS and Linux:

1. **Unit tests** (`npm test`).
2. **URL handler round trip**: `tests/auth/sso.test.ts` registers the `moodlemcp://`
   handler, opens a `moodlemcp://` URL through the OS and checks that the handler
   got it. It runs when `MOODLE_MCP_E2E_HANDLER=1`, after `npm run build`, and
   re-points your `moodlemcp://` handler at your checkout.
3. **Login end to end**: [`e2e/login-flow.mjs`](e2e/login-flow.mjs) starts the real MCP
   server and a real browser, then logs in against a mock Moodle that copies Moodle
   4.1's `launch.php`. The "user" clicks through Chrome's DevTools protocol, which
   counts as real input. It covers three logins with the browser left open: first
   use, an expired token while still logged in to Moodle, and both expired. It also
   checks the token file (mode 600 on macOS/Linux).
   - **Linux:** `npm run e2e:linux` runs it in Docker (Chromium on Xvfb, as a
     plain X session and as GNOME). If this machine has a saved token and
     `MOODLE_URL`, the container then uses the token that went through the Linux
     login against the real Moodle: overview, PDF text, attendance, a course download.
   - **Windows:** run it with Edge in a throwaway profile (PowerShell):

     ```powershell
     $env:E2E_BROWSER_PROFILE = "$env:TEMP\edge-e2e"
     $edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
     $env:BROWSER = "`"$edge`" --user-data-dir=$env:E2E_BROWSER_PROFILE --remote-debugging-port=9222 --no-first-run %s"
     node e2e/login-flow.mjs
     ```
   - **macOS:** the same, with Chrome (see the `other-os` job in
     [`.github/workflows/ci.yml`](.github/workflows/ci.yml)). CI's macOS runners are real Macs.

`$BROWSER` (a command line, `%s` for the URL) is how the tests pick the browser. Users
can set it too.

## Before opening a PR

```bash
npm run lint
npm run build
npm run test:coverage
```

Coverage is gated at 80% only on the logic layer (`env.ts`, `moodle/client.ts`,
`moodle/params.ts`, `auth/secretStore.ts`, `auth/ssoProtocol.ts`; see
`vitest.config.ts`). The tool files are thin wrappers over Moodle's JSON and are
verified against a real Moodle account instead.

CI runs them, plus the login tests on all three OS, on every PR.

## Branches and versions

```
feature/x ──PR──▶ develop ──▶ release/x.y.z ──PR──▶ main ──▶ v x.y.z-alpha.N ──(you decide)──▶ v x.y.z (stable)
```

1. Branch off `develop` (`feature/<name>`, or `fix/<name>`) and open the PR against
   `develop`, the default branch. Squash-merge it once CI passes.
2. To ship what's on `develop`, set the next version on `develop` first (a small PR
   running `npm version minor --no-git-tag-version`, or `patch`), then create
   `release/<version>` from `develop` and open a PR to `main`. Merge it with
   **Create a merge commit**, not squash, so `main` and `develop` keep a shared history.
   If the release needs a fix, fix it on `develop` and merge `develop` into the
   release branch.
3. Each merge into `main` publishes an alpha (`v<version>-alpha.N`, a GitHub
   pre-release). Users get it with `#main`.
4. When an alpha is good, publish it as stable: **Actions → Release → Run workflow**
   (or `gh workflow run release.yml`). This creates `v<version>`, marks it as
   the latest release and moves the `stable` tag, which the README installs.

`main` and `develop` are protected: changes go through PRs whose checks pass. Only
`release/*` branches can merge into `main` (the `release-pr` check), with a version
that isn't stable yet.

## Adding a new Moodle tool

Tools live in [`src/tools/`](src/tools), one file per Moodle feature area,
split into `core/` (account/course-level: auth, courses, grades, assignments,
etc.) and `activities/` (one file per Moodle activity module type: forums,
quizzes, choice, glossary, etc. — mirrors Moodle's own `mod_*` naming). Each
file is wired up in [`src/index.ts`](src/index.ts) via a `registerXTools(server)`
function.

Before writing a tool, verify the Moodle web service function you're
targeting is actually enabled for your `moodle_mobile_app` service — the
functions available to a given token are listed in the response of
`core_webservice_get_site_info`. Not every Moodle instance enables every
function (this project's own #1 and #10 issues were closed as blocked for
exactly this reason).

If the handler does any non-trivial data transformation (filtering,
flattening, combining multiple API calls), pull that logic into a small pure
function exported from the same file and add a unit test for it under
`tests/tools/` — see `extractModuleFiles` in `src/tools/core/courses.ts` or
`isPendingSubmission` in `src/tools/core/assignments.ts` for the pattern. Thin
tools that just forward Moodle's JSON response don't need tests of their own.

## Google Calendar

`moodle_add_to_google_calendar` logs in to Google in the browser (OAuth for desktop apps:
PKCE, answer on `127.0.0.1`) and saves the login next to the Moodle token
(`src/google/`). It only asks for `calendar.app.created`: it can make a "Moodle" calendar
and edit it, but not see the user's other calendars.

Users configure nothing, but the project needs **one** OAuth client, which identifies the
app to Google. Without it the tool isn't registered. To create it, once, in the
[Google Cloud console](https://console.cloud.google.com):

1. Create a project and enable the **Google Calendar API**.
2. Under **Google Auth Platform**, set the audience to **External**, add the
   `calendar.app.created` scope, and publish the app (**In production**). While it is in
   testing, only listed test users can log in, and each login expires after 7 days.
3. Under **Clients**, create one of type **Desktop app**.
4. Try it with `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in your `.env`. To ship it,
   fill in `CLIENT_ID` and `CLIENT_SECRET` in `src/google/auth.ts`. Google treats a desktop
   client's secret as public, since anyone can read it from the installed app.

If Google classifies the scope as sensitive, users see an "unverified app" warning, and the
project is [limited to 100 users](https://support.google.com/cloud/answer/7454865) until
Google verifies it.

## Adding a guided workflow

Workflows live in [`src/prompts.ts`](src/prompts.ts). A workflow is a prompt
that names the tools to call, in order, and the shape of the answer. Add one
when a request keeps needing the same 3+ tool calls. If a single tool call
would answer it, improve that tool's description or the server instructions
in [`src/index.ts`](src/index.ts) instead.

## Security

Please don't include real Moodle tokens, usernames, or passwords in issues,
PRs, or commit messages — see the [Security](README.md#security)
section of the README for how the project handles credentials.
