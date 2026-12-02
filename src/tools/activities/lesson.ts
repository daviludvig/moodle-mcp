import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId, resolveCourseIds } from "../../moodle/client.js";
import { json, LIST_TEXT, READ_ONLY } from "../result.js";

export function registerLessonTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_lessons",
    {
      title: "List Lesson activities",
      description: "Returns Lesson activities (self-paced/branching content) in the given courses.",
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
      const result = await callMoodleFunction("mod_lesson_get_lessons_by_courses", { courseids: ids });
      return json(result, LIST_TEXT);
    }
  );

  server.registerTool(
    "moodle_get_lesson_grade",
    {
      title: "Lesson grade",
      description: "Returns the student's grade on a Lesson activity (obtained via moodle_get_lessons).",
      annotations: READ_ONLY,
      inputSchema: {
        lessonid: z.number().describe("Lesson activity ID"),
      },
    },
    async ({ lessonid }) => {
      const userid = await getCurrentUserId();
      const result = await callMoodleFunction("mod_lesson_get_user_grade", { lessonid, userid });
      return json(result);
    }
  );
}
