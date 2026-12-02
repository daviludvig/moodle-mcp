import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentCourses, getCurrentUserId, getEnrolledCourses } from "../../moodle/client.js";
import { getAnnouncements } from "../activities/forums.js";
import { getPendingSubmissions } from "./assignments.js";
import type { CourseSection } from "./courses.js";
import { json, READ_ONLY } from "../result.js";

const DAY = 86400;
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

interface ActionEvent {
  name: string;
  timesort: number;
  modulename?: string;
  url?: string;
  course?: { id: number; fullname: string };
}

interface UpdateInstance {
  contextlevel: string;
  id: number;
  updates: Array<{ name: string }>;
}

/** Names each changed module (instance id = cmid) using the course contents. */
export function describeUpdates(sections: CourseSection[], instances: UpdateInstance[]) {
  const modules = new Map(sections.flatMap((s) => s.modules.map((m) => [m.id, { section: s.name, mod: m }] as const)));
  return instances
    .filter((i) => i.contextlevel === "module")
    .map((i) => {
      const found = modules.get(i.id);
      return {
        cmid: i.id,
        name: found?.mod.name ?? `(hidden item ${i.id})`,
        type: found?.mod.modname,
        section: found?.section,
        changed: i.updates.map((u) => u.name),
      };
    });
}

// One failing section (e.g. a function the site disabled) shouldn't hide the rest.
function settled<T>(r: PromiseSettledResult<T>): T | { error: string } {
  return r.status === "fulfilled" ? r.value : { error: r.reason instanceof Error ? r.reason.message : String(r.reason) };
}

export function registerOverviewTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_overview",
    {
      title: "Overview: what needs my attention",
      description:
        "One call that gathers the context for most student questions: this semester's courses, " +
        "assignments still to submit (due within `days`, plus undated ones), upcoming calendar " +
        "deadlines, announcements from the last 7 days, and unread notification/message counts. " +
        "Start here for 'what do I have to do', 'what's new' or planning requests.",
      annotations: READ_ONLY,
      inputSchema: {
        days: z.number().optional().describe("How far ahead to look for deadlines. Defaults to 14."),
      },
    },
    async ({ days }) => {
      const horizon = days ?? 14;
      const now = Math.floor(Date.now() / 1000);
      const courses = await getCurrentCourses();
      const ids = courses.map((c) => c.id);
      const userid = await getCurrentUserId();

      const [pending, events, announcements, notifications, conversations] = await Promise.allSettled([
        ids.length ? getPendingSubmissions(ids) : Promise.resolve([]),
        callMoodleFunction<{ events: ActionEvent[] }>("core_calendar_get_action_events_by_timesort", {
          timesortfrom: now,
          timesortto: now + horizon * DAY,
          limitnum: 50,
        }),
        ids.length ? getAnnouncements(ids, 3, now - 7 * DAY) : Promise.resolve([]),
        callMoodleFunction<number>("message_popup_get_unread_popup_notification_count", { useridto: userid }),
        callMoodleFunction<number>("core_message_get_unread_conversations_count", { useridto: userid }),
      ]);

      const names = new Map(courses.map((c) => [c.id, String(c.fullname ?? c.id)]));
      const overview = {
        now: iso(now),
        courses: courses.map((c) => ({ id: c.id, name: names.get(c.id) })),
        pendingSubmissions:
          pending.status === "fulfilled"
            ? pending.value
                .filter((p) => p.duedate === 0 || p.duedate <= now + horizon * DAY)
                .sort((a, b) => (a.duedate || Infinity) - (b.duedate || Infinity))
                .map((p) => ({ ...p, course: names.get(p.courseid), due: p.duedate ? iso(p.duedate) : "no due date" }))
            : settled(pending),
        upcomingDeadlines:
          events.status === "fulfilled"
            ? events.value.events.map((e) => ({
                name: e.name,
                course: e.course?.fullname,
                type: e.modulename,
                when: iso(e.timesort),
                url: e.url,
              }))
            : settled(events),
        recentAnnouncements: settled(announcements),
        unreadNotifications: settled(notifications),
        unreadConversations: settled(conversations),
      };
      return json(overview);
    }
  );

  server.registerTool(
    "moodle_get_course_updates",
    {
      title: "What changed in my courses",
      description:
        "Lists course items that were added or changed in the last `days` days (new files, edited " +
        "pages, new forum discussions, grades, ...). Without courseids, checks this semester's courses.",
      annotations: READ_ONLY,
      inputSchema: {
        days: z.number().optional().describe("Look back this many days. Defaults to 7."),
        courseids: z.array(z.number()).optional().describe("Course IDs. Omit for this semester's courses."),
      },
    },
    async ({ days, courseids }) => {
      const since = Math.floor(Date.now() / 1000) - (days ?? 7) * DAY;
      const enrolled = await getEnrolledCourses();
      const courses = courseids?.length ? enrolled.filter((c) => courseids.includes(c.id)) : await getCurrentCourses();

      const perCourse = await Promise.all(
        courses.map(async (c) => {
          const res = await callMoodleFunction<{ instances: UpdateInstance[] }>("core_course_get_updates_since", {
            courseid: c.id,
            since,
          });
          if (res.instances.length === 0) return null;
          const sections = await callMoodleFunction<CourseSection[]>("core_course_get_contents", { courseid: c.id });
          return { courseid: c.id, course: String(c.fullname ?? c.id), items: describeUpdates(sections, res.instances) };
        })
      );
      const changed = perCourse.filter((c) => c !== null);
      const text = changed.length
        ? JSON.stringify(changed, null, 2)
        : `No changes in ${courses.length} course(s) in the last ${days ?? 7} days.`;
      return { content: [{ type: "text", text }] };
    }
  );
}
