import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getEnrolledCourses } from "../../moodle/client.js";

// Read-only: mod_feedback_process_page (submitting responses) is intentionally
// left out — filling out a survey is a real action for the student to take
// themselves, not something to automate silently.
export function registerFeedbackTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_feedbacks",
    {
      title: "List Feedback (survey) activities",
      description: "Returns Feedback activities (course evaluations, self-assessment surveys) in the given courses.",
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
      const result = await callMoodleFunction("mod_feedback_get_feedbacks_by_courses", { courseids: ids });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_feedback_analysis",
    {
      title: "Feedback response analysis",
      description:
        "Returns the aggregate response analysis for a Feedback activity (obtained via moodle_get_feedbacks). " +
        "Fails with 'nopermission' unless the teacher shows it to students and this student has answered.",
      inputSchema: {
        feedbackid: z.number().describe("Feedback activity ID"),
      },
    },
    async ({ feedbackid }) => {
      const result = await callMoodleFunction("mod_feedback_get_analysis", { feedbackid });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
