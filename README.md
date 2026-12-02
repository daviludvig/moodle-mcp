# Moodle MCP

Ask your AI about your Moodle: deadlines, grades, announcements, and what's inside your teachers' PDFs and slides.

[![CI](https://github.com/daviludvig/moodle-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/daviludvig/moodle-mcp/actions/workflows/ci.yml)
![Windows | macOS | Linux](https://img.shields.io/badge/works%20on-Windows%20%7C%20macOS%20%7C%20Linux-informational)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## Why this one

- **No token to copy.** Log in on your university's own page, in your own browser, single sign-on included. When the login expires, it opens again by itself.
- **It reads the material, not just the file names.** It searches inside PDFs, slides, Word files and forum replies, in all your courses at once, and opens the Google Drive links teachers share.
- **Any language.** Portuguese, Russian, Arabic, Chinese, Japanese, Hindi: nothing in it depends on the words of one language.
- **Windows, macOS and Linux**, with the whole login tested on the three at every change.

There are [other Moodle servers](docs/compare.md), and some fit other needs better.

## Install

**1.** With [Node.js](https://nodejs.org) 20 or newer, run:

```bash
npm install -g https://github.com/daviludvig/moodle-mcp/releases/latest/download/moodle-mcp.tgz
```

**2.** Add it to your AI app, with your Moodle's address. On Windows, replace the final `moodle-mcp` with `cmd /c moodle-mcp`.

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

Claude Desktop, VS Code, Cursor or another app: [see here](docs/help.md#claude-desktop-vs-code-cursor-and-other-apps).

**3.** Ask something. The first time, your browser opens: log in to Moodle as you always do. There are no tokens to copy, and your password never passes through this tool.

## What you can ask

- *"What do I have to do this week?"*
- *"How is the final grade computed in Computer Networks?"*
- *"Which slides explain interpolation?"*
- *"What's my attendance in each course?"*
- *"Find the exam dates in the syllabus and add them to my Google Calendar (or Outlook)."*
- *"Save report.pdf as a draft in the Software Engineering assignment."*
- *"Download every file from Operating Systems."*

It only reads your Moodle, with two exceptions, and only when you ask: marking your attendance and saving a file as an assignment draft. It never hands in your work.

## More

- [Help](docs/help.md): problems, updating, uninstalling, privacy
- [All tools](docs/tools.md)
- [Contributing](CONTRIBUTING.md)

[MIT](LICENSE) license. Not affiliated with Moodle.
