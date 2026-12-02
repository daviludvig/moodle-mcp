import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction } from "../../moodle/client.js";
import { json, LIST_TEXT, pick, READ_ONLY } from "../result.js";

const EVENT_FIELDS = "id name activityname activitystr modulename instance eventtype timesort overdue description location url".split(" ");

export function registerCalendarTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_calendar_events",
    {
      title: "Calendar events",
      description:
        "Returns upcoming calendar events (exams, due dates, special classes) across all enrolled " +
        "courses, sorted by time.",
      annotations: READ_ONLY,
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
      const { events } = await callMoodleFunction<{ events: Array<{ course?: object }> }>("core_calendar_get_action_events_by_timesort", {
        timesortfrom: timestart ?? Math.floor(Date.now() / 1000),
        timesortto: timeend,
        limitnum: limit ?? 20,
      });
      return json(events.map((e) => ({ ...pick(e, EVENT_FIELDS), course: e.course && pick(e.course, ["id", "fullname"]) })), LIST_TEXT);
    }
  );
}
