import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction } from "../../moodle/client.js";
import { json, READ_ONLY } from "../result.js";

export function registerDashboardTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_course_timeline",
    {
      title: "Course timeline (dashboard view)",
      description:
        "Returns enrolled courses classified the same way the Moodle dashboard does, so old finished " +
        "courses don't drown out the ones actually active this semester.",
      annotations: READ_ONLY,
      inputSchema: {
        classification: z
          .enum(["inprogress", "past", "future", "allincludinghidden"])
          .optional()
          .describe("Defaults to 'inprogress' (the current semester's active courses)."),
      },
    },
    async ({ classification }) => {
      const result = await callMoodleFunction("core_course_get_enrolled_courses_by_timeline_classification", {
        classification: classification ?? "inprogress",
      });
      return json(result);
    }
  );

  server.registerTool(
    "moodle_get_recent_items",
    {
      title: "Recently accessed items",
      description: "Returns activities/resources the student has recently viewed, across all courses.",
      annotations: READ_ONLY,
      inputSchema: {},
    },
    async () => {
      const result = await callMoodleFunction("block_recentlyaccesseditems_get_recent_items", {});
      return json(result);
    }
  );
}
