import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId } from "../../moodle/client.js";
import { json, READ_ONLY } from "../result.js";

export function registerGroupTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_course_groups",
    {
      title: "Course group membership",
      description:
        "Returns the groups the student belongs to in a course — useful for group assignments/projects. " +
        "Whether member lists are included depends on the Moodle version.",
      annotations: READ_ONLY,
      inputSchema: {
        courseid: z.number().describe("Numeric course ID (obtained via moodle_list_courses)"),
      },
    },
    async ({ courseid }) => {
      const userid = await getCurrentUserId();
      const result = await callMoodleFunction("core_group_get_course_user_groups", { courseid, userid });
      return json(result);
    }
  );
}
