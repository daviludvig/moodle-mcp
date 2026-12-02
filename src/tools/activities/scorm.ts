import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId, resolveCourseIds } from "../../moodle/client.js";
import { json, LIST_TEXT, READ_ONLY } from "../result.js";

export function registerScormTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_scorm_packages",
    {
      title: "List SCORM packages",
      description: "Returns SCORM activities (interactive content bundles) in the given courses.",
      annotations: READ_ONLY,
      inputSchema: {
        courseids: z
          .array(z.number())
          .optional()
          .describe("List of course IDs. Omit for this semester's courses."),
      },
    },
    async ({ courseids }) => {
      const ids = await resolveCourseIds(courseids);
      const result = await callMoodleFunction("mod_scorm_get_scorms_by_courses", { courseids: ids });
      return json(result, LIST_TEXT);
    }
  );

  server.registerTool(
    "moodle_get_scorm_progress",
    {
      title: "SCORM attempts",
      description:
        "Returns how many attempts the student has made at a SCORM package " +
        "(obtained via moodle_get_scorm_packages).",
      annotations: READ_ONLY,
      inputSchema: {
        scormid: z.number().describe("SCORM activity ID"),
      },
    },
    async ({ scormid }) => {
      const userid = await getCurrentUserId();
      const result = await callMoodleFunction("mod_scorm_get_scorm_attempt_count", { scormid, userid });
      return json(result);
    }
  );
}
