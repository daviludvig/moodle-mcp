# Moodle MCP

**Ask your AI about your Moodle:** deadlines, grades, what's inside your teachers' PDFs and slides, announcements, attendance. Works with Claude, Codex, Gemini, GitHub Copilot, Cursor and any app that supports MCP.

[![CI](https://github.com/daviludvig/moodle-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/daviludvig/moodle-mcp/actions/workflows/ci.yml)
[![Windows | macOS | Linux](https://img.shields.io/badge/works%20on-Windows%20%7C%20macOS%20%7C%20Linux-informational)](#works-on-your-computer)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

You log in on your university's own Moodle page, in your browser (SSO like CAS or gov.br included). No passwords or tokens to copy. When the login expires, the browser opens again by itself.

## Install

You need [Node.js](https://nodejs.org) 20 or newer.

**1.** Install:

```bash
npm install -g github:daviludvig/moodle-mcp#stable
```

This is the stable version. To try new features first, install the alpha with `#main` instead of `#stable` ([versions](https://github.com/daviludvig/moodle-mcp/releases)).

**2.** Add it to your AI app, with your Moodle's address (the one you open in the browser). On Windows, write `cmd /c moodle-mcp` where these say `moodle-mcp`.

```bash
# Claude Code
claude mcp add moodle -s user -e MOODLE_URL=https://moodle.your-university.edu -- moodle-mcp

# Codex
codex mcp add moodle --env MOODLE_URL=https://moodle.your-university.edu -- moodle-mcp

# Gemini CLI
gemini mcp add -s user -e MOODLE_URL=https://moodle.your-university.edu moodle moodle-mcp

# GitHub Copilot CLI
copilot mcp add moodle --env MOODLE_URL=https://moodle.your-university.edu -- moodle-mcp
```

**3.** Ask something. The first time, a browser window opens: log in, and your AI carries on.

<details>
<summary><b>Claude Desktop, VS Code (Copilot), Cursor or another app</b></summary>

Add this server to the app's MCP config (Claude Desktop: **Settings → Developer → Edit Config**; VS Code: `.vscode/mcp.json`, under `"servers"`; Cursor: `~/.cursor/mcp.json`; Gemini CLI: `~/.gemini/settings.json`):

```json
{
  "mcpServers": {
    "moodle": {
      "command": "moodle-mcp",
      "env": { "MOODLE_URL": "https://moodle.your-university.edu" }
    }
  }
}
```

On Windows, use `"command": "cmd"` with `"args": ["/c", "moodle-mcp"]`. Then restart the app.

**Codex** gives each tool 60 seconds, and the first login can take longer. Add `tool_timeout_sec = 300` under `[mcp_servers.moodle]` in `~/.codex/config.toml`, or just ask again after logging in. **Gemini CLI** only starts MCP servers in folders you have trusted.
</details>

To update, run the install command again. To uninstall: `npm uninstall -g moodle-mcp`.

## What you can ask

- *"What do I have to do this week?"*
- *"What did the teachers announce in the last few days?"*
- *"How is the final grade computed in Computer Networks? When are the exams?"* (it reads the course page and the teacher's documents to find out)
- *"Where did the teacher explain interpolation?"* (searches inside PDFs, slides, Word files and forum replies)
- *"Read the statement of the next assignment in Software Engineering and make me a checklist."*
- *"What's my attendance in each course? Am I close to the limit?"*
- *"Put my Moodle deadlines in my Google Calendar."* (Google Calendar opens and you click **Add**; it stays updated)
- *"Find the exam dates in the syllabus and add them to my Google Calendar."* (each exam opens filled in and you click **Save**)
- *"Download every file from Operating Systems to my computer."*

Apps that support MCP prompts also get ready-made workflows (in Claude Code, type `/`): `mcp__moodle__weekly_plan`, `whats_new`, `course_briefing`, `study_guide`, `assignment_help` and `grade_check`.

<details>
<summary><b>Everything it can do</b></summary>

| Area | Tools |
|---|---|
| **Start here** | `moodle_get_overview`: this semester's courses, pending work, deadlines, recent announcements and unread counts, in one call |
| **Material** | `moodle_search_materials` (item names, forum posts and replies, and the text inside PDFs, slides and Word files; any language, ignoring accents), `moodle_read_activity` (Page, Book, Label, File, Folder, URL, Assignment), `moodle_read_file` (PDF, PowerPoint and Word text by page or slide, text, images), `moodle_download_course_files` |
| **Courses** | `moodle_list_courses`, `moodle_get_course_info` (teachers, syllabus), `moodle_get_course_contents` (the course page as an outline), `moodle_get_module_files`, `moodle_get_course_updates` |
| **Deadlines** | `moodle_get_pending_submissions`, `moodle_get_assignments`, `moodle_get_submission_status` (grade and feedback), `moodle_get_calendar_events`, `moodle_add_to_google_calendar`, `moodle_get_course_timeline`, `moodle_get_recent_items` |
| **Grades** | `moodle_get_grades`, `moodle_get_course_completion`, `moodle_get_activities_completion`, `moodle_get_badges` |
| **Messages** | `moodle_get_announcements`, `moodle_get_forums`, `moodle_get_forum_discussions`, `moodle_get_forum_posts`, `moodle_get_messages`, `moodle_get_conversation_messages`, `moodle_get_notifications`, `moodle_get_course_groups` |
| **Quizzes** | `moodle_get_quizzes`, `moodle_get_quiz_attempts`, `moodle_get_quiz_attempt_review` |
| **Attendance** | `moodle_get_attendance`; `moodle_mark_attendance` marks your own attendance in an open session, only when you ask (needs the Attendance plugin) |
| **Other activities** | Glossary, Choice, Feedback, Wiki, Lesson, SCORM, Workshop, BigBlueButton |
| **Account** | `moodle_whoami`, `moodle_login`, `moodle_logout` |

Everything is read-only except `moodle_mark_attendance`. Tools that take no course look at this semester's courses.
</details>

## Works on your computer

Windows 10/11, macOS and Linux, with any Moodle where the official Moodle app works.

Every change is tested on all three systems, with a real browser (Edge, Chrome, Chromium) doing the whole login: open the browser, log in, return to the server, save the token. The test also covers a login expiring while the browser is still open ([CI](https://github.com/daviludvig/moodle-mcp/actions/workflows/ci.yml), [how](CONTRIBUTING.md#testing-on-every-os)).

<details>
<summary><b>Something not working?</b></summary>

- **The browser didn't open, or nothing happened after logging in.** Ask again, or run `moodle_login`. If the browser asks whether to open "Moodle MCP" or a `moodlemcp` link, allow it. If Moodle shows "Click here if the app does not open automatically", click it.
- **"Environment variable MOODLE_URL is not set".** The `MOODLE_URL` part of the setup is missing. Use only your Moodle's base address, without `/login` or `/my`.
- **A tool says a function isn't available.** Your Moodle has turned that feature off for apps. Nothing can be done from this side.
- **Log in with another account.** Run `moodle_logout`; the next request asks you to log in again.
- **Use a specific browser for the login.** Set `BROWSER` in the server's environment, for example `"BROWSER": "firefox"`.
</details>

<details>
<summary><b>Privacy and security</b></summary>

- Your password never passes through this tool: you type it on your Moodle's own page.
- The login token stays on your computer. On Windows it is encrypted for your account (DPAPI, `%APPDATA%\moodle-mcp\token.dat`). On macOS and Linux it is in `~/.config/moodle-mcp/token`, readable only by you.
- Adding your Moodle calendar to Google Calendar gives Google a private link to read it. This tool never gets access to your Google account. To undo it, remove the calendar in Google Calendar's settings.
- Login replies are signature-checked, and files are downloaded only from your own Moodle.
- To remove everything: run `moodle_logout`, uninstall, then delete the login link handler. On Windows, run `reg delete HKCU\Software\Classes\moodlemcp /f`. On macOS, delete `~/Library/Application Support/moodle-mcp`. On Linux, delete `~/.local/share/moodle-mcp` and `~/.local/share/applications/moodlemcp-handler.desktop`.
</details>

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) to build from source, run the tests and add a tool.

## License

[MIT](LICENSE)
