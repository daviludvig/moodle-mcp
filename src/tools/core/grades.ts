import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId } from "../../moodle/client.js";
import { json, READ_ONLY } from "../result.js";

export function registerGradeTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_grades",
    {
      title: "Student grades",
      description:
        "Returns the user's grades. Without courseid, returns the overall summary across all courses; " +
        "with courseid, returns the per-item breakdown for that course.",
      annotations: READ_ONLY,
      inputSchema: {
        courseid: z
          .number()
          .optional()
          .describe("Course ID for a per-item breakdown. Omit for the overall summary."),
      },
    },
    async ({ courseid }) => {
      const userid = await getCurrentUserId();
      const result = courseid
        ? await callMoodleFunction("gradereport_user_get_grade_items", { courseid, userid })
        : await callMoodleFunction("gradereport_overview_get_course_grades", { userid });
      return json(result);
    }
  );
}
