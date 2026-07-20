import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId } from "../../moodle/client.js";

// Read-only by design: sending a message is a real, hard-to-undo action
// (e.g. to a professor), so it's intentionally left out of this tool set.
export function registerMessageTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_messages",
    {
      title: "List Moodle conversations",
      description:
        "Returns the student's private message conversations (with professors, classmates, etc.), " +
        "most recent first.",
      inputSchema: {
        limit: z.number().optional().describe("Max number of conversations to return. Defaults to 20."),
      },
    },
    async ({ limit }) => {
      const userid = await getCurrentUserId();
      const result = await callMoodleFunction("core_message_get_conversations", {
        userid,
        limitnum: limit ?? 20,
      });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
