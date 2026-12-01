import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentCourses, getEnrolledCourses } from "../../moodle/client.js";
import { htmlToText } from "../../moodle/text.js";

interface Forum {
  id: number;
  course: number;
  type: string;
  name: string;
}

interface Discussion {
  discussion: number; // the discussion id ("id" is its first post)
  name: string;
  subject?: string;
  message: string;
  userfullname?: string;
  created: number;
  timemodified: number;
}

export interface Announcement {
  courseid: number;
  forum: string;
  discussionid: number;
  subject: string;
  author?: string;
  posted: string;
  text: string;
}

/**
 * Latest posts of each course's announcements ("news") forum, newest first.
 * sinceSeconds drops older posts.
 */
export async function getAnnouncements(courseids: number[], perCourse: number, sinceSeconds = 0): Promise<Announcement[]> {
  const forums = await callMoodleFunction<Forum[]>("mod_forum_get_forums_by_courses", { courseids });
  const lists = await Promise.all(
    forums
      .filter((f) => f.type === "news")
      .map(async (forum) => {
        const res = await callMoodleFunction<{ discussions: Discussion[] }>("mod_forum_get_forum_discussions", {
          forumid: forum.id,
          sortorder: -1,
          page: 0,
          perpage: perCourse,
        });
        return res.discussions.map((d) => ({ forum, d }));
      })
  );
  return lists
    .flat()
    .filter(({ d }) => d.created >= sinceSeconds)
    .sort((a, b) => b.d.created - a.d.created)
    .map(({ forum, d }) => ({
      courseid: forum.course,
      forum: forum.name,
      discussionid: d.discussion,
      subject: d.subject ?? d.name,
      author: d.userfullname,
      posted: new Date(d.created * 1000).toISOString(),
      text: htmlToText(d.message),
    }));
}

export function registerForumTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_announcements",
    {
      title: "Teacher announcements",
      description:
        "Returns the latest posts from each course's Announcements (news) forum, as plain text, newest " +
        "first. Teachers often post exam dates, schedule changes and assignment details here. Without " +
        "courseids, checks this semester's courses.",
      inputSchema: {
        courseids: z.array(z.number()).optional().describe("Course IDs. Omit for this semester's courses."),
        per_course: z.number().optional().describe("Posts per course. Defaults to 5."),
        days: z.number().optional().describe("Only posts from the last N days. Omit for no limit."),
      },
    },
    async ({ courseids, per_course, days }) => {
      const ids = courseids?.length ? courseids : (await getCurrentCourses()).map((c) => c.id);
      const since = days ? Math.floor(Date.now() / 1000) - days * 86400 : 0;
      const posts = ids.length ? await getAnnouncements(ids, per_course ?? 5, since) : [];
      return { content: [{ type: "text", text: JSON.stringify(posts, null, 2) }] };
    }
  );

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
