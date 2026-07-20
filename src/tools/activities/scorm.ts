import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId, getEnrolledCourses } from "../../moodle/client.js";

export function registerScormTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_scorm_packages",
    {
      title: "List SCORM packages",
      description: "Returns SCORM activities (interactive content bundles) in the given courses.",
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
      const result = await callMoodleFunction("mod_scorm_get_scorms_by_courses", { courseids: ids });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_scorm_progress",
    {
      title: "SCORM attempt/progress data",
      description:
        "Returns the student's attempt count and tracked data for a SCORM package " +
        "(obtained via moodle_get_scorm_packages).",
      inputSchema: {
        scormid: z.number().describe("SCORM activity ID"),
      },
    },
    async ({ scormid }) => {
      // Not verified live: no course in the test account uses a SCORM package.
      const userid = await getCurrentUserId();
      const result = await callMoodleFunction("mod_scorm_get_scorm_attempt_count", { scormid, userid });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
