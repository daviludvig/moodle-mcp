# Other Moodle servers for AI apps

There are many, and some fit other needs better. This compares the ones made for students that people use most, from their own READMEs and code on 2026-12-02. "Not found" means we looked and didn't see it. If something is wrong or has changed, please open an issue.

| | Log in | Works on | Finds text inside files | Writes to Moodle |
|---|---|---|---|---|
| **This project** | Your own browser and your university's page. Opens again by itself when the login expires | Windows, macOS, Linux | PDF, PowerPoint, Word, pages and forum replies, all courses in one request | Only attendance and assignment drafts, when you ask |
| [Faixiang/Moodle-MCP](https://github.com/Faixiang/Moodle-MCP) | Copy a token from Moodle | Python 3.8+ | No: downloads files, doesn't read them | No |
| [loyaniu/moodle-mcp](https://github.com/loyaniu/moodle-mcp) | Copy a token from Moodle | Python | No: names of sections, items and files | Enrols in courses |
| [G36maid/moodle-mcp](https://github.com/G36maid/moodle-mcp) | Command in the terminal. Universities with single sign-on need their own driver | Windows, macOS, Linux; one program, no Node or Python | Not found; reads PDF, Word and PowerPoint | Submits assignments, as drafts by default |
| [matheussilvano/moodle-mcp](https://github.com/matheussilvano/moodle-mcp) | Copy a token from Moodle | Python | Yes, after indexing each course | Submits assignments |
| [moodle-study-mcp](https://github.com/Sevthered/moodle-study-mcp) | A Chrome or Edge window it opens | Windows, macOS | Not found; reads files one at a time | No |
| [moodle-cli](https://github.com/bunizao/moodle-cli) | University sign-in in the browser | Windows, macOS, Linux | Not found; searches forums | Submits assignments and posts in forums |
| [falkenslab/moodle-mcp](https://github.com/falkenslab/moodle-mcp) | A browser window it opens and controls | Windows, macOS, Linux | Not found | Almost everything, about 260 tools |

## When another one is the better choice

- **You teach.** falkenslab/moodle-mcp grades, builds quizzes and manages courses. This project is for students.
- **You want the AI to hand in your assignments.** G36maid/moodle-mcp, moodle-cli and matheussilvano/moodle-mcp do it. This one stops at the draft, and you hand it in.
- **You only use the Claude or ChatGPT website, or the phone.** They can't reach a program on your computer. moodle-cli can put a private copy on your own Cloudflare account.
- **Your Moodle has turned off access for the mobile app.** This project needs it. falkenslab/moodle-mcp works through the browser instead.

## How we check what we say

- The whole login runs on Windows, macOS and Linux, with real browsers, on every change ([how](../CONTRIBUTING.md#testing-on-every-os)).
- Every tool runs against [Moodle's public demo school](https://school.moodledemo.net), on the newest Moodle, and is used on a university's Moodle 4.1 ([how](../CONTRIBUTING.md#testing-every-tool)).
- Search is tested in Portuguese, German, Danish, Polish, Vietnamese, Turkish, Russian, Greek, Arabic, Hebrew, Hindi, Chinese, Japanese, Korean and Thai ([the tests](../tests/moodle/search.test.ts)).
