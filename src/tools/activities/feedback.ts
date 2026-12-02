import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, resolveCourseIds } from "../../moodle/client.js";
import { json, LIST_TEXT, READ_ONLY } from "../result.js";

// Read-only: mod_feedback_process_page (submitting responses) is intentionally
// left out — filling out a survey is a real action for the student to take
// themselves, not something to automate silently.
export function registerFeedbackTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_feedbacks",
    {
      title: "List Feedback (survey) activities",
      description: "Returns Feedback activities (course evaluations, self-assessment surveys) in the given courses.",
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
      const result = await callMoodleFunction("mod_feedback_get_feedbacks_by_courses", { courseids: ids });
      return json(result, LIST_TEXT);
    }
  );

  server.registerTool(
    "moodle_get_feedback_analysis",
    {
      title: "Feedback response analysis",
      description:
        "Returns the aggregate response analysis for a Feedback activity (obtained via moodle_get_feedbacks). " +
        "Fails with 'nopermission' unless the teacher shows it to students and this student has answered.",
      annotations: READ_ONLY,
      inputSchema: {
        feedbackid: z.number().describe("Feedback activity ID"),
      },
    },
    async ({ feedbackid }) => {
      const result = await callMoodleFunction("mod_feedback_get_analysis", { feedbackid });
      return json(result);
    }
  );
}
