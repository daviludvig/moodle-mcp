import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId, getEnrolledCourses } from "../../moodle/client.js";

export function registerLessonTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_lessons",
    {
      title: "List Lesson activities",
      description: "Returns Lesson activities (self-paced/branching content) in the given courses.",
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
      const result = await callMoodleFunction("mod_lesson_get_lessons_by_courses", { courseids: ids });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_lesson_grade",
    {
      title: "Lesson grade",
      description: "Returns the student's grade on a Lesson activity (obtained via moodle_get_lessons).",
      inputSchema: {
        lessonid: z.number().describe("Lesson activity ID"),
      },
    },
    async ({ lessonid }) => {
      // Not verified live: no course in the test account uses a Lesson activity.
      const userid = await getCurrentUserId();
      const result = await callMoodleFunction("mod_lesson_get_user_grade", { lessonid, userid });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
