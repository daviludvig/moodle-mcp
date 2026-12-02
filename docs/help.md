# Help

## Claude Desktop, VS Code, Cursor and other apps

**ChatGPT's desktop app:** **Settings → MCP servers**, add a **STDIO** server with the command `moodle-mcp` and the variable `MOODLE_URL`. It shares this setup with Codex, so if you ran the Codex command it is already there.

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

## Something not working?

- **The browser didn't open, or nothing happened after logging in.** Ask again, or run `moodle_login`. If the browser asks whether to open "Moodle MCP" or a `moodlemcp` link, allow it. If Moodle shows "Click here if the app does not open automatically", click it.
- **"Environment variable MOODLE_URL is not set".** The `MOODLE_URL` part of the setup is missing. Use only your Moodle's base address, without `/login` or `/my`.
- **A tool says a function isn't available.** Your Moodle has turned that feature off for apps. Nothing can be done from this side.
- **Log in with another account.** Run `moodle_logout`; the next request asks you to log in again.
- **Use a specific browser for the login.** Set `BROWSER` in the server's environment, for example `"BROWSER": "firefox"`.
- **Codex gives up during the first login.** It gives each tool 60 seconds. Ask again after logging in, or add `tool_timeout_sec = 300` under `[mcp_servers.moodle]` in `~/.codex/config.toml`.
- **Gemini CLI shows the server as disabled.** It only starts MCP servers in folders you have trusted.

## Update, alpha versions and uninstall

- **Update:** run the install command again.
- **Try new features first, or go back to an older version:** pick one in [versions](https://github.com/daviludvig/moodle-mcp/releases) and run `npm install -g` with the address of its `moodle-mcp.tgz`.
- **Uninstall:** `npm uninstall -g @daviludvig/moodle-mcp` (`moodle-mcp` for 0.3.0 and older). To leave nothing behind, see the last item below.

## Privacy and security

- Your password never passes through this tool: you type it on your Moodle's own page.
- The login token stays on your computer. On Windows it is encrypted for your account (DPAPI, `%APPDATA%\moodle-mcp\token.dat`). On macOS and Linux it is in `~/.config/moodle-mcp/token`, readable only by you.
- Adding your Moodle calendar to Google Calendar or Outlook gives Google or Microsoft a private link to read it. This tool never gets access to your account there. To undo it, remove the calendar in Google Calendar or Outlook.
- Files it reads are kept in the `moodle-mcp` folder inside your temporary folder, with their text, so searches are fast. `moodle_logout` deletes the text; you can delete the folder at any time.
- Google Drive and Docs links: what is shared with everyone is read directly. For the rest, your browser opens, you choose the Google account that has access, and the browser downloads the file to your Downloads folder, where this tool reads it. It never gets access to your Google account, and the file stays there until you delete it.
- Login replies are signature-checked, and files are downloaded only from your own Moodle.
- To remove everything: run `moodle_logout`, uninstall, then delete the login link handler. On Windows, run `reg delete HKCU\Software\Classes\moodlemcp /f` and delete `%APPDATA%\moodle-mcp`. On macOS, delete `~/Library/Application Support/moodle-mcp`. On Linux, delete `~/.local/share/moodle-mcp` and `~/.local/share/applications/moodlemcp-handler.desktop`.
