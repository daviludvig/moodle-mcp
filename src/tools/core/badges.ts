import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { callMoodleFunction, getCurrentUserId } from "../../moodle/client.js";

export function registerBadgeTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_badges",
    {
      title: "Student badges",
      description: "Returns the badges the student has earned (name, course, date issued).",
      inputSchema: {},
    },
    async () => {
      const userid = await getCurrentUserId();
      const result = await callMoodleFunction("core_badges_get_user_badges", { userid });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
