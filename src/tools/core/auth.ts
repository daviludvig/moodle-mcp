import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { clearToken } from "../../auth/secretStore.js";
import { startBrowserLogin } from "../../auth/sso.js";
import { clearCache } from "../../moodle/cache.js";
import { resetSession } from "../../moodle/client.js";

export function registerAuthTools(server: McpServer): void {
  server.registerTool(
    "moodle_login",
    {
      title: "Log in to Moodle via the browser",
      description:
        "Opens the browser to (re)authenticate with Moodle (SSO flow). " +
        "Usually not needed manually: the other tools trigger this on their own " +
        "when the token expires. Use it to force a renewal.",
      inputSchema: {},
    },
    async () => {
      await startBrowserLogin();
      return { content: [{ type: "text", text: "Login complete, token saved securely." }] };
    }
  );

  server.registerTool(
    "moodle_logout",
    {
      title: "Log out and clear the saved Moodle token",
      description:
        "Deletes the encrypted token saved on this machine and clears the current session. " +
        "The next tool call (or moodle_login) will trigger a fresh browser login.",
      inputSchema: {},
    },
    async () => {
      clearToken();
      resetSession();
      clearCache();
      return {
        content: [{ type: "text", text: "Logged out. The saved token and the cached course text were deleted." }],
      };
    }
  );
}
