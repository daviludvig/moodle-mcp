# Moodle MCP

**Ask Claude about your Moodle.** Courses, grades, deadlines, PDFs from your teachers, forums, quizzes and more, from any MCP client.

[![CI](https://github.com/daviludvig/moodle-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/daviludvig/moodle-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D20-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-informational)](#requirements)
[![MCP](https://img.shields.io/badge/MCP-server-8A2BE2)](https://modelcontextprotocol.io)

```text
You:    What do I have due this week, and summarize the PDF from today's Calculus class.
Claude: (logs you in through the browser if needed, checks your deadlines, reads the PDF) ...
```

- **No tokens, no passwords.** You log in on your university's normal Moodle page in your browser. That works with SSO too (CAS, SAML, gov.br).
- **Login happens on its own.** On first use, or when your session expires, a browser window opens. You sign in, and Claude carries on with your request.
- **Reads your course files.** Claude gets the text of PDFs page by page, reads text files, and sees images.
- **Read-only by default.** It never submits, posts or sends anything. The one exception is marking your own attendance, and only when you ask for it.

## Quick start

**1. Install** (needs [Node.js](https://nodejs.org) 20 or newer):

```bash
npm install -g github:daviludvig/moodle-mcp
```

**2. Add it to Claude Code.** Replace the URL with your Moodle's address, the one you open in the browser:

```bash
# macOS / Linux
claude mcp add moodle -s user -e MOODLE_URL=https://moodle.your-university.edu -- moodle-mcp

# Windows
claude mcp add moodle -s user -e MOODLE_URL=https://moodle.your-university.edu -- cmd /c moodle-mcp
```

**3. Ask something**, for example *"What are my pending assignments?"* A browser window opens the first time. Log in, and you're done.

<details>
<summary><b>Claude Desktop</b></summary>

Open **Settings → Developer → Edit Config** and add:

```json
{
  "mcpServers": {
    "moodle": {
      "command": "cmd",
      "args": ["/c", "moodle-mcp"],
      "env": { "MOODLE_URL": "https://moodle.your-university.edu" }
    }
  }
}
```

On macOS and Linux, use `"command": "moodle-mcp"` and drop `args`. Restart Claude Desktop.
</details>

<details>
<summary><b>VS Code (GitHub Copilot)</b></summary>

Add to `.vscode/mcp.json` (or run **MCP: Open User Configuration**). On macOS and Linux, use `"command": "moodle-mcp"` and drop `args`:

```json
{
  "servers": {
    "moodle": {
      "command": "cmd",
      "args": ["/c", "moodle-mcp"],
      "env": { "MOODLE_URL": "https://moodle.your-university.edu" }
    }
  }
}
```
</details>

<details>
<summary><b>Cursor</b></summary>

Add to `~/.cursor/mcp.json`. On macOS and Linux, use `"command": "moodle-mcp"` and drop `args`:

```json
{
  "mcpServers": {
    "moodle": {
      "command": "cmd",
      "args": ["/c", "moodle-mcp"],
      "env": { "MOODLE_URL": "https://moodle.your-university.edu" }
    }
  }
}
```
</details>

<details>
<summary><b>Any other MCP client</b></summary>

Run `moodle-mcp` over stdio, with the `MOODLE_URL` environment variable set to your Moodle address. On Windows, wrap it as `cmd /c moodle-mcp`.
</details>

**Update:** run the install command again. **Uninstall:** `npm uninstall -g moodle-mcp`.

## Things to ask

- *"What do I have to do this week?"*
- *"Find the slides about recursion in Data Structures and explain them to me."*
- *"Read the statement of the Physics lab assignment and make me a checklist."*
- *"What did the teachers announce in the last few days?"*
- *"How is the final grade computed in Calculus, and what do I need on the last exam to pass?"*
- *"Download every file from Operating Systems to my computer."*

## Guided workflows

Ready-made recipes for the most common requests. Each one tells Claude which tools to chain, so it collects the right context before answering. In Claude Code, type `/` and pick `mcp__moodle__<name>`. Other clients list them as prompts or slash commands.

| Workflow | What you get |
|---|---|
| `weekly_plan` | Everything due soon across your courses, read and estimated, turned into a day-by-day plan |
| `whats_new` | Announcements, new or changed material, released grades and unread messages, grouped by course |
| `course_briefing` | Teachers, syllabus, how grading works, what was covered, and what's next in one course |
| `study_guide` | Summary, key concepts and practice questions built from the course material on a topic |
| `assignment_help` | Statement, attachments, deadline and feedback for an assignment, plus a plan (it never submits for you) |
| `grade_check` | Current grades, what's missing, and the minimum score you need to pass |

## What it can do

| Area | Tools |
|---|---|
| **Start here** | `moodle_get_overview`: this semester's courses, pending work, deadlines, recent announcements and unread counts, in one call |
| **Read material** | `moodle_search_materials` (search all courses and their forum posts, ignoring accents), `moodle_read_activity` (any item: Page, Book, Label, File, Folder, URL, Assignment), `moodle_read_file` (PDF text by page, text, images), `moodle_download_course_files` |
| **Courses** | `moodle_list_courses`, `moodle_get_course_info` (teachers and syllabus), `moodle_get_course_contents`, `moodle_get_module_files`, `moodle_get_course_updates` (what changed recently) |
| **Deadlines and assignments** | `moodle_get_pending_submissions`, `moodle_get_assignments`, `moodle_get_submission_status` (grade and teacher feedback), `moodle_get_calendar_events`, `moodle_get_course_timeline`, `moodle_get_recent_items` |
| **Grades and progress** | `moodle_get_grades`, `moodle_get_course_completion`, `moodle_get_activities_completion`, `moodle_get_badges` |
| **Communication** | `moodle_get_announcements`, `moodle_get_forums`, `moodle_get_forum_discussions`, `moodle_get_forum_posts`, `moodle_get_messages`, `moodle_get_conversation_messages`, `moodle_get_notifications`, `moodle_get_course_groups` |
| **Quizzes** | `moodle_get_quizzes`, `moodle_get_quiz_attempts`, `moodle_get_quiz_attempt_review` |
| **Other activities** | Glossary, Choice, Feedback, Wiki, Lesson, SCORM, Workshop, BigBlueButton (sessions and recordings) |
| **Attendance** | `moodle_get_attendance` (your attendance percentage and open sessions), `moodle_mark_attendance` (marks your own attendance in an open session, only when you ask; needs the Attendance plugin) |
| **Account** | `moodle_whoami`, `moodle_login` (force a new login), `moodle_logout` |

Tools that take no course cover this semester's courses. If your Moodle doesn't set course end dates, a course counts as current for about six months after it starts. Word and PowerPoint files are saved to your temp folder, and the tool returns the file path so your client can open them.

## Requirements

- **Windows 10/11, macOS or Linux** (Linux needs `xdg-utils`, which desktop distributions ship).
- **Node.js 20+.**
- A Moodle site that has the **mobile app** enabled. Almost every site does: if the official Moodle app works for you, this works too.

## Troubleshooting

<details>
<summary><b>The browser didn't open / login timed out</b></summary>

You have 3 minutes to log in. Ask again, or run the `moodle_login` tool. If your browser asks whether to open "Moodle MCP" (or a `moodlemcp` link), allow it: that step hands the login back to the server.
</details>

<details>
<summary><b>"Environment variable MOODLE_URL is not set"</b></summary>

The `-e MOODLE_URL=...` part (or the `env` block in the JSON config) is missing. Use only the base address of your Moodle, without `/login` or `/my`.
</details>

<details>
<summary><b>A tool says the function isn't available</b></summary>

Each Moodle site decides which features it exposes to apps. Some sites turn off a few of them (course completion, for example), and nothing can be done about that from this side.
</details>

<details>
<summary><b>Log in with a different account</b></summary>

Run `moodle_logout`. The next request opens the login again.
</details>

## Security

- Your password never passes through this tool. You type it on your Moodle's own page.
- Where the session token is kept:
  - **Windows:** encrypted with DPAPI at `%APPDATA%\moodle-mcp\token.dat`. Only your Windows account on this machine can decrypt it.
  - **macOS / Linux:** at `~/.config/moodle-mcp/token`, readable only by your user (permissions 600), the way `gh` and `ssh` keep credentials.
- Each login callback is signature-checked, so a forged login link is rejected.
- Files are only downloaded from your own Moodle site. The token is never sent anywhere else.
- To undo everything, run `moodle_logout`, then remove the `moodlemcp://` login handler:
  - **Windows:** `reg delete HKCU\Software\Classes\moodlemcp /f`
  - **macOS:** `rm -rf ~/Library/Application\ Support/moodle-mcp`
  - **Linux:** `rm -r ~/.local/share/applications/moodlemcp-handler.desktop ~/.local/share/moodle-mcp`

## Contributing

Bug reports and pull requests are welcome. To build from source, run the tests or add a tool, see [CONTRIBUTING.md](CONTRIBUTING.md). It also explains how the browser login works.

## License

[MIT](LICENSE)
