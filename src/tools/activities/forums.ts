import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentCourses, resolveCourseIds } from "../../moodle/client.js";
import { htmlToText } from "../../moodle/text.js";
import { json, LIST_TEXT, READ_ONLY } from "../result.js";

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
      annotations: READ_ONLY,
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
      return json(posts);
    }
  );

  server.registerTool(
    "moodle_get_forums",
    {
      title: "List course forums",
      description: "Returns the discussion forums available in the given courses. Without courseids, checks this semester's courses.",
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
      const forums = await callMoodleFunction("mod_forum_get_forums_by_courses", { courseids: ids });
      return json(forums, LIST_TEXT);
    }
  );

  server.registerTool(
    "moodle_get_forum_discussions",
    {
      title: "Forum discussion topics",
      description: "Returns the discussion topics posted in a specific forum (obtained via moodle_get_forums).",
      annotations: READ_ONLY,
      inputSchema: {
        forumid: z.number().describe("Forum ID"),
      },
    },
    async ({ forumid }) => {
      const discussions = await callMoodleFunction("mod_forum_get_forum_discussions", { forumid });
      return json(discussions);
    }
  );

  server.registerTool(
    "moodle_get_forum_posts",
    {
      title: "Forum discussion posts",
      description: "Returns the posts/replies within a specific forum discussion (obtained via moodle_get_forum_discussions).",
      annotations: READ_ONLY,
      inputSchema: {
        discussionid: z.number().describe("Discussion ID"),
      },
    },
    async ({ discussionid }) => {
      const posts = await callMoodleFunction("mod_forum_get_discussion_posts", { discussionid });
      return json(posts);
    }
  );
}
