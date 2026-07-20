import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction } from "../../moodle/client.js";

export function registerCalendarTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_calendar_events",
    {
      title: "Calendar events",
      description:
        "Returns upcoming calendar events (exams, due dates, special classes) across all enrolled " +
        "courses, sorted by time.",
      inputSchema: {
        timestart: z
          .number()
          .optional()
          .describe("Unix timestamp (seconds) to start from. Defaults to now."),
        timeend: z.number().optional().describe("Unix timestamp (seconds) to end at. Omit for no upper bound."),
        limit: z.number().optional().describe("Max number of events to return. Defaults to 20."),
      },
    },
    async ({ timestart, timeend, limit }) => {
      const result = await callMoodleFunction("core_calendar_get_action_events_by_timesort", {
        timesortfrom: timestart,
        timesortto: timeend,
        limitnum: limit ?? 20,
      });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
