# moodle-mcp

An [MCP](https://modelcontextprotocol.io) server that lets Claude read a student's Moodle grades, assignments, and course content — authenticating through the same browser-based SSO flow the official Moodle mobile app uses, so it works even on institutions that gate Moodle behind CAS/SAML single sign-on.

[![CI](https://github.com/daviludvig/moodle-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/daviludvig/moodle-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Platform: Windows](https://img.shields.io/badge/platform-Windows-0078D6?logo=windows&logoColor=white)](#requirements)

## Why this exists

Most Moodle integrations assume you can just POST a username and password to `login/token.php` and get a web service token back. That breaks the moment an institution puts CAS, SAML, or gov.br in front of Moodle — which is common at public universities. Rather than asking an admin for a manually-issued token, this server drives the exact same **"login via browser"** handshake the official Moodle mobile app uses for SSO sites (`admin/tool/mobile/launch.php`), so any student can authenticate with zero admin involvement.

## Features

- **Works with CAS/SAML-protected Moodle sites** — no admin token needed.
- **No plaintext secrets on disk.** The access token is encrypted with Windows DPAPI (the same mechanism behind saved Wi-Fi passwords) and is only decryptable by your Windows account, on this machine.
- **Self-healing auth.** If the token expires mid-conversation, the affected tool call automatically reopens the browser, waits for you to log in, and retries.
- **Small, typed, tested surface.** No framework, no unnecessary abstractions — MCP tools mapped directly to Moodle web service calls, grouped by domain under [`src/tools/`](src/tools).

## How it works

Moodle's official mobile app supports SSO-protected sites through a documented but rarely-implemented flow:

1. The app opens `{moodleUrl}/admin/tool/mobile/launch.php?service=...&passport=...&urlscheme=...` in the system browser.
2. The user authenticates normally in the browser (CAS, SAML, gov.br — whatever the institution uses).
3. Moodle mints a web service token, base64-encodes `signature:::token:::privateToken`, and redirects the browser to `{urlscheme}://token=<payload>`.
4. The OS hands that custom-scheme URL off to whichever app registered it.

This project implements the app's half of that handshake for a desktop MCP server instead of a mobile app:

- [`startBrowserLogin`](src/auth/sso.ts) registers a custom `moodlemcp://` protocol under `HKEY_CURRENT_USER` in the Windows registry (scoped to your account only, trivially reversible), opens the login URL, and polls for the callback.
- The protocol handler runs through a small VBScript wrapper ([`sso.ts`](src/auth/sso.ts) generates it at runtime) so the callback doesn't flash a console window.
- `signature` is validated as `md5(siteUrl + passport)` — exactly how the official app validates it — before the token is trusted.
- The resulting token is encrypted via DPAPI ([`secretStore.ts`](src/auth/secretStore.ts)) and never touches `.env` or any plaintext file.

See [`src/auth/sso.ts`](src/auth/sso.ts) for the full implementation and [`tests/auth/sso.test.ts`](tests/auth/sso.test.ts) for the protocol-level tests.

## Project structure

```
src/
  auth/          SSO login flow, DPAPI-backed token store, protocol handler
    sso.ts
    secretStore.ts
    ssoHandler.ts
  moodle/
    client.ts    Moodle web service REST client (auth, retry, timeout, TTL)
    params.ts    Nested array/object -> Moodle bracket-notation param serializer
  tools/         One file per Moodle feature area (41 tools); each exports registerXTools(server)
    core/        Account/course-level tools (auth, courses, grades, assignments,
                 calendar, completion, badges, groups, dashboard, messages, notifications)
    activities/  One file per Moodle activity module type (forums, quizzes,
                 choice, feedback, glossary, wiki, lesson, scorm, workshop, bigbluebutton)
  cli/
    login.ts     npm run login entry point
  env.ts         Shared config/env resolution
  index.ts       Wires the MCP server together and registers all tool modules
tests/           Mirrors src/, one test file per tested module
```

## Requirements

This is a **Windows-only** tool — it relies on the Windows registry, DPAPI, and VBScript to implement the login flow described above. It will not run on macOS/Linux as-is.

- Windows 10/11
- Node.js ≥ 20

## Installation

```bash
git clone https://github.com/daviludvig/moodle-mcp.git
cd moodle-mcp
npm install
npm run build
```

## Configuration

Create a `.env` file (see [`.env.example`](.env.example)):

```
MOODLE_URL=https://your-institution.moodle.com
MOODLE_SERVICE=moodle_mobile_app
```

That's it — no credentials go in this file. `MOODLE_SERVICE` defaults to `moodle_mobile_app`, which is already enabled on virtually every Moodle instance (it's what the official app relies on).

## Authenticating

```bash
npm run login
```

This opens your default browser at the Moodle login page. Once you sign in, the token is captured automatically and encrypted to `%APPDATA%\moodle-mcp\token.dat`. If your institution doesn't support SSO, `MOODLE_USERNAME`/`MOODLE_PASSWORD` in `.env` are used as a fallback for direct `login/token.php` authentication instead.

## Available tools

| Tool | Description |
|---|---|
| `moodle_whoami` | Confirms authentication and returns basic info about the logged-in user |
| `moodle_list_courses` | Lists the courses the user is enrolled in |
| `moodle_get_course_contents` | Sections, lessons and materials for a course (`courseid`) |
| `moodle_get_module_files` | Downloadable files (slides, PDFs, folders) from a course, with direct URLs |
| `moodle_get_grades` | Overall grade summary (no `courseid`) or a per-course breakdown |
| `moodle_get_assignments` | Assignments and due dates, for one or all enrolled courses |
| `moodle_get_pending_submissions` | Only the assignments not yet submitted, filtered and sorted by urgency |
| `moodle_get_calendar_events` | Upcoming exams/deadlines/events, sorted by time |
| `moodle_get_course_completion` | Overall course completion % (some institutions disable this report for students) |
| `moodle_get_activities_completion` | Per-activity completion status within a course |
| `moodle_get_forums` | Lists the discussion forums in a course |
| `moodle_get_forum_discussions` | Discussion topics within a forum |
| `moodle_get_forum_posts` | Posts/replies within a discussion |
| `moodle_get_quizzes` | Lists a course's quizzes, due dates and attempts allowed |
| `moodle_get_quiz_attempts` | The student's previous attempts on a quiz |
| `moodle_get_quiz_attempt_review` | Per-question answers and feedback for a specific attempt |
| `moodle_get_messages` | Lists private message conversations (read-only — sending is intentionally not implemented) |
| `moodle_get_notifications` | Unread system notifications (grades released, new forum posts, etc.) |
| `moodle_get_badges` | Badges the student has earned |
| `moodle_get_course_groups` | The student's group membership in a course |
| `moodle_get_course_timeline` | Enrolled courses classified past/in-progress/future, like the Moodle dashboard |
| `moodle_get_recent_items` | Recently viewed activities/resources across all courses |
| `moodle_get_glossaries` / `moodle_search_glossary` | Course glossaries and term search within one |
| `moodle_get_choices` / `moodle_get_choice_results` | Choice (poll) activities and their results |
| `moodle_get_feedbacks` / `moodle_get_feedback_analysis` | Feedback (survey) activities and aggregate analysis |
| `moodle_get_wikis` / `moodle_get_wiki_pages` / `moodle_get_wiki_page_content` | Wiki activities and page content |
| `moodle_get_lessons` / `moodle_get_lesson_grade` | Lesson activities and the student's grade |
| `moodle_get_scorm_packages` / `moodle_get_scorm_progress` | SCORM packages and attempt/progress data |
| `moodle_get_workshops` / `moodle_get_workshop_status` | Workshop (peer assessment) activities and status |
| `moodle_get_bbb_sessions` / `moodle_get_bbb_recordings` | BigBlueButton sessions and recordings |
| `moodle_login` | Forces a browser re-login (the other tools trigger this automatically on token expiry) |
| `moodle_logout` | Deletes the saved token and clears the current session |

Most tools default to "all enrolled courses" when `courseids` is omitted. A
handful of activity-type tools (Lesson, Choice, Feedback, Wiki, SCORM,
Workshop, BigBlueButton) were verified against the enabled-functions list but
not against a real instance of that activity — none of this project's own
test courses happen to use them. Their list-by-course calls are confirmed
working; the per-instance detail calls follow Moodle's documented parameter
conventions but carry a `// Not verified live` comment in the source until
someone can confirm them against a course that actually has one.

## Connecting to Claude Code

```bash
claude mcp add moodle -s user -- node "C:\path\to\moodle-mcp\dist\index.js"
```

No credentials are needed in the command — everything is resolved from `.env` and the encrypted token store at runtime.

## Testing

```bash
npm run lint            # ESLint
npm run build           # tsc
npm run test:coverage   # Vitest + coverage gate
```

CI runs the same three steps on `windows-latest` on every push and pull request (see [`.github/workflows/ci.yml`](.github/workflows/ci.yml)) — a Linux/macOS runner can't exercise the registry/DPAPI paths this project depends on.

**Coverage is gated at 80% (statements/branches/functions/lines), but only on the actual logic layer** — `env.ts`, `moodle/client.ts`, `moodle/params.ts`, `auth/secretStore.ts`, `auth/ssoProtocol.ts` (see `vitest.config.ts`). The ~30 files under `src/tools/` are thin wrappers that call `callMoodleFunction` and forward Moodle's JSON response; they're measured and reported but not gated, because mocking the Moodle API just to hit a number there has near-zero signal — this project verifies those against a real Moodle account instead (see [CONTRIBUTING.md](CONTRIBUTING.md)).

To manually verify the full loop end to end, use the [MCP Inspector](https://github.com/modelcontextprotocol/inspector):

```bash
npx @modelcontextprotocol/inspector node dist/index.js
```

## Security notes

- The Moodle access token is encrypted with DPAPI and stored outside the repository, at `%APPDATA%\moodle-mcp\token.dat`. It is not readable by another Windows account or on another machine.
- The custom protocol handler (`HKEY_CURRENT_USER\Software\Classes\moodlemcp`) is scoped to your user account and can be removed at any time with `reg delete HKCU\Software\Classes\moodlemcp /f`.
- The login callback's signature is verified before any token is trusted (see [How it works](#how-it-works)) — a spoofed callback URL is rejected.
- `.env` and the DPAPI-encrypted token file are both git-ignored; no secret should ever reach a commit.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, the testing checklist, and how to add a new tool.

## License

[MIT](LICENSE)
