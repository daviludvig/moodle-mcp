import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getEnrolledCourses } from "../../moodle/client.js";

export function registerForumTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_forums",
    {
      title: "List course forums",
      description: "Returns the discussion forums available in the given courses. Without courseids, checks all enrolled courses.",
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
      const forums = await callMoodleFunction("mod_forum_get_forums_by_courses", { courseids: ids });
      return { content: [{ type: "text", text: JSON.stringify(forums, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_forum_discussions",
    {
      title: "Forum discussion topics",
      description: "Returns the discussion topics posted in a specific forum (obtained via moodle_get_forums).",
      inputSchema: {
        forumid: z.number().describe("Forum ID"),
      },
    },
    async ({ forumid }) => {
      const discussions = await callMoodleFunction("mod_forum_get_forum_discussions_paginated", { forumid });
      return { content: [{ type: "text", text: JSON.stringify(discussions, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_forum_posts",
    {
      title: "Forum discussion posts",
      description: "Returns the posts/replies within a specific forum discussion (obtained via moodle_get_forum_discussions).",
      inputSchema: {
        discussionid: z.number().describe("Discussion ID"),
      },
    },
    async ({ discussionid }) => {
      const posts = await callMoodleFunction("mod_forum_get_discussion_posts", { discussionid });
      return { content: [{ type: "text", text: JSON.stringify(posts, null, 2) }] };
    }
  );
}
