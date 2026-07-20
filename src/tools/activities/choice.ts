import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getEnrolledCourses } from "../../moodle/client.js";

// Read-only: mod_choice_submit_choice_response (voting) is intentionally left
// out — casting a vote on the student's behalf is a real action that
// shouldn't happen without explicit, individual confirmation.
export function registerChoiceTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_choices",
    {
      title: "List Choice (poll) activities",
      description: "Returns Choice activities (quick single-question polls) in the given courses.",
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
      const result = await callMoodleFunction("mod_choice_get_choices_by_courses", { courseids: ids });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_choice_results",
    {
      title: "Choice results",
      description:
        "Returns the options and (if visible to students) aggregate results for a Choice activity, " +
        "obtained via moodle_get_choices.",
      inputSchema: {
        choiceid: z.number().describe("Choice activity ID"),
      },
    },
    async ({ choiceid }) => {
      // Not verified live: no course in the test account uses a Choice activity.
      const result = await callMoodleFunction("mod_choice_get_choice_results", { choiceid });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
