import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId } from "../../moodle/client.js";
import { json, READ_ONLY } from "../result.js";

export function registerNotificationTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_notifications",
    {
      title: "System notifications",
      description:
        "Returns the student's Moodle notifications (grade released, assignment graded, new forum " +
        "post, etc.) — the same feed as the bell icon in the Moodle UI.",
      annotations: READ_ONLY,
      inputSchema: {
        limit: z.number().optional().describe("Max number of notifications to return. Defaults to 20."),
      },
    },
    async ({ limit }) => {
      const userid = await getCurrentUserId();
      const result = await callMoodleFunction("message_popup_get_popup_notifications", {
        useridto: userid,
        limit: limit ?? 20,
        offset: 0,
      });
      return json(result);
    }
  );
}
