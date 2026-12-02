import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId, resolveCourseIds } from "../../moodle/client.js";
import { json, LIST_TEXT, READ_ONLY } from "../result.js";

export function registerWorkshopTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_workshops",
    {
      title: "List Workshop activities",
      description: "Returns Workshop (peer assessment) activities in the given courses, with their current phase.",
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
      const result = await callMoodleFunction("mod_workshop_get_workshops_by_courses", { courseids: ids });
      return json(result, LIST_TEXT);
    }
  );

  server.registerTool(
    "moodle_get_workshop_status",
    {
      title: "Workshop status (submission + assessments)",
      description:
        "Returns the student's phase/task overview for a Workshop — their own submission, and " +
        "assessments they've given or received (obtained via moodle_get_workshops).",
      annotations: READ_ONLY,
      inputSchema: {
        workshopid: z.number().describe("Workshop activity ID"),
      },
    },
    async ({ workshopid }) => {
      const userid = await getCurrentUserId();
      const result = await callMoodleFunction("mod_workshop_get_user_plan", { workshopid, userid });
      return json(result);
    }
  );
}
