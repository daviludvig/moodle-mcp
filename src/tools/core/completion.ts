import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId } from "../../moodle/client.js";

export function registerCompletionTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_course_completion",
    {
      title: "Course completion status",
      description:
        "Returns the overall completion percentage and remaining criteria for a course. " +
        "Note: some institutions disable this report for students (Moodle returns a " +
        "'cannotviewreport' error in that case) — moodle_get_activities_completion is a " +
        "more reliable per-activity alternative.",
      inputSchema: {
        courseid: z.number().describe("Numeric course ID (obtained via moodle_list_courses)"),
      },
    },
    async ({ courseid }) => {
      const userid = await getCurrentUserId();
      const result = await callMoodleFunction("core_completion_get_course_completion_status", {
        courseid,
        userid,
      });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_activities_completion",
    {
      title: "Activity completion status",
      description:
        "Returns the completion status (completed, pending, not started) of each trackable " +
        "activity in a course. Empty results mean the course doesn't have activity completion " +
        "tracking enabled, not that something is broken.",
      inputSchema: {
        courseid: z.number().describe("Numeric course ID (obtained via moodle_list_courses)"),
      },
    },
    async ({ courseid }) => {
      const userid = await getCurrentUserId();
      const result = await callMoodleFunction("core_completion_get_activities_completion_status", {
        courseid,
        userid,
      });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
