import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId, getEnrolledCourses } from "../../moodle/client.js";

export function registerWorkshopTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_workshops",
    {
      title: "List Workshop activities",
      description: "Returns Workshop (peer assessment) activities in the given courses, with their current phase.",
      inputSchema: {
        courseids: z
          .array(z.number())
          .optional()
          .describe("List of course IDs. Omit for all enrolled courses."),
      },
    },
    async ({ courseids }) => {
      let ids = courseids;
      if (!ids || ids.length === 0) {
        const courses = await getEnrolledCourses();
        ids = courses.map((c) => c.id);
      }
      const result = await callMoodleFunction("mod_workshop_get_workshops_by_courses", { courseids: ids });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_workshop_status",
    {
      title: "Workshop status (submission + assessments)",
      description:
        "Returns the student's phase/task overview for a Workshop — their own submission, and " +
        "assessments they've given or received (obtained via moodle_get_workshops).",
      inputSchema: {
        workshopid: z.number().describe("Workshop activity ID"),
      },
    },
    async ({ workshopid }) => {
      // Not verified live: no course in the test account uses a Workshop activity.
      const userid = await getCurrentUserId();
      const result = await callMoodleFunction("mod_workshop_get_user_plan", { workshopid, userid });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
