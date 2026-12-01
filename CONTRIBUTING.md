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

1. [`startBrowserLogin`](src/auth/sso.ts) registers a `moodlemcp://` protocol
   under `HKEY_CURRENT_USER` and opens
   `{MOODLE_URL}/admin/tool/mobile/launch.php?service=...&passport=...&urlscheme=moodlemcp`.
2. The user logs in normally. Moodle redirects to
   `moodlemcp://token=<base64 of signature:::token:::privateToken>`.
3. Windows runs [`ssoHandler.ts`](src/auth/ssoHandler.ts) through a small
   VBScript launcher (so no console window flashes). The handler drops the URL in
   a callback file that `startBrowserLogin` is polling for.
4. `signature` is checked as `md5(siteUrl + passport)`, as the official app
   does, and the token is encrypted with DPAPI
   ([`secretStore.ts`](src/auth/secretStore.ts)).

[`client.ts`](src/moodle/client.ts) starts this flow on its own when no token
is saved, and again when Moodle answers `invalidtoken`. Concurrent tool calls
share a single login.

## Project structure

```
src/
  auth/          Browser SSO login, DPAPI token store, protocol handler
  moodle/        REST client (auth, retry, timeout, file download), param serializer, HTML-to-text
  tools/core/    Account/course-level tools (courses + files, grades, assignments, calendar, ...)
  tools/activities/  One file per Moodle activity type (forums, quizzes, wiki, ...)
  prompts.ts     Guided workflows (MCP prompts) that chain tools for common requests
  cli/login.ts   `npm run login`
  index.ts       Server instructions (request -> tool map) and tool/prompt registration
tests/           Mirrors src/
```

## Windows only

This project relies on the Windows registry, DPAPI, and VBScript to implement
the browser SSO login (see [`src/auth/`](src/auth)). It will not run on
macOS/Linux as-is — see [issue #11](https://github.com/daviludvig/moodle-mcp/issues/11)
if you want to help with cross-platform support.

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

All three run in CI on every push/PR (`windows-latest`, since the OS-specific
code above can't be exercised on a Linux runner). `main` is protected: the
`build-lint-test` check must pass before a PR can merge, and force-pushes/
deletions are blocked.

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
