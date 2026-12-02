import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, resolveCourseIds } from "../../moodle/client.js";
import { json, LIST_TEXT, READ_ONLY } from "../result.js";

// Read-only: mod_choice_submit_choice_response (voting) is intentionally left
// out — casting a vote on the student's behalf is a real action that
// shouldn't happen without explicit, individual confirmation.
export function registerChoiceTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_choices",
    {
      title: "List Choice (poll) activities",
      description: "Returns Choice activities (quick single-question polls) in the given courses.",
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
      const result = await callMoodleFunction("mod_choice_get_choices_by_courses", { courseids: ids });
      return json(result, LIST_TEXT);
    }
  );

  server.registerTool(
    "moodle_get_choice_results",
    {
      title: "Choice results",
      description:
        "Returns the options and (if visible to students) aggregate results for a Choice activity, " +
        "obtained via moodle_get_choices.",
      annotations: READ_ONLY,
      inputSchema: {
        choiceid: z.number().describe("Choice activity ID"),
      },
    },
    async ({ choiceid }) => {
      const result = await callMoodleFunction("mod_choice_get_choice_results", { choiceid });
      return json(result);
    }
  );
}
