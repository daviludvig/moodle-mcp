import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, resolveCourseIds } from "../../moodle/client.js";
import { json, LIST_TEXT, READ_ONLY } from "../result.js";

export function registerBigBlueButtonTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_bbb_sessions",
    {
      title: "List BigBlueButton sessions",
      description: "Returns BigBlueButton (video conferencing) activities in the given courses, with join info.",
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
      const result = await callMoodleFunction("mod_bigbluebuttonbn_get_bigbluebuttonbns_by_courses", {
        courseids: ids,
      });
      return json(result, LIST_TEXT);
    }
  );

  server.registerTool(
    "moodle_get_bbb_recordings",
    {
      title: "BigBlueButton recordings",
      description: "Returns available recordings for a BigBlueButton session (obtained via moodle_get_bbb_sessions).",
      annotations: READ_ONLY,
      inputSchema: {
        bbbid: z.number().describe("BigBlueButton activity ID"),
      },
    },
    async ({ bbbid }) => {
      const result = await callMoodleFunction("mod_bigbluebuttonbn_get_recordings", { bigbluebuttonbnid: bbbid });
      return json(result);
    }
  );
}
