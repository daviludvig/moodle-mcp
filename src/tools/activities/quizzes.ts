import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId, getEnrolledCourses } from "../../moodle/client.js";

export function registerQuizTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_quizzes",
    {
      title: "List course quizzes",
      description:
        "Returns the quizzes available in the given courses, with due dates and the number of " +
        "attempts allowed. Without courseids, checks all enrolled courses.",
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
      const quizzes = await callMoodleFunction("mod_quiz_get_quizzes_by_courses", { courseids: ids });
      return { content: [{ type: "text", text: JSON.stringify(quizzes, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_quiz_attempts",
    {
      title: "Quiz attempts",
      description: "Returns the student's previous attempts on a quiz (grade, date, state), obtained via moodle_get_quizzes.",
      inputSchema: {
        quizid: z.number().describe("Quiz ID"),
      },
    },
    async ({ quizid }) => {
      const userid = await getCurrentUserId();
      const attempts = await callMoodleFunction("mod_quiz_get_user_attempts", {
        quizid,
        userid,
        status: "all",
      });
      return { content: [{ type: "text", text: JSON.stringify(attempts, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_quiz_attempt_review",
    {
      title: "Quiz attempt review",
      description: "Returns the detailed review (answers and per-question feedback) of a specific quiz attempt.",
      inputSchema: {
        attemptid: z.number().describe("Attempt ID (obtained via moodle_get_quiz_attempts)"),
      },
    },
    async ({ attemptid }) => {
      const review = await callMoodleFunction("mod_quiz_get_attempt_review", { attemptid });
      return { content: [{ type: "text", text: JSON.stringify(review, null, 2) }] };
    }
  );
}
