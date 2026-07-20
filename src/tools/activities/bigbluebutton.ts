import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getEnrolledCourses } from "../../moodle/client.js";

export function registerBigBlueButtonTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_bbb_sessions",
    {
      title: "List BigBlueButton sessions",
      description: "Returns BigBlueButton (video conferencing) activities in the given courses, with join info.",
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
      const result = await callMoodleFunction("mod_bigbluebuttonbn_get_bigbluebuttonbns_by_courses", {
        courseids: ids,
      });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_bbb_recordings",
    {
      title: "BigBlueButton recordings",
      description: "Returns available recordings for a BigBlueButton session (obtained via moodle_get_bbb_sessions).",
      inputSchema: {
        bbbid: z.number().describe("BigBlueButton activity ID"),
      },
    },
    async ({ bbbid }) => {
      // Not verified live: no course in the test account uses BigBlueButton.
      // bigbluebuttonbnids as an array is a best guess based on the plugin's
      // other batch-oriented functions — double-check against a real call
      // before relying on this.
      const result = await callMoodleFunction("mod_bigbluebuttonbn_get_recordings", {
        bigbluebuttonbnids: [bbbid],
      });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
