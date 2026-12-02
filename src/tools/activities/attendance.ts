import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentCourses } from "../../moodle/client.js";
import { htmlToText } from "../../moodle/text.js";
import type { CourseSection } from "../core/courses.js";
import { READ_ONLY } from "../result.js";

// mod_attendance exposes no web service functions to students; the official
// app reads and self-marks through tool_mobile_get_content with the plugin's
// mobile handler, so this does the same. All checks (time window, password,
// IP, allowed statuses) run on the server.

interface MobileContent {
  templates: Array<{ id: string; html: string }>;
}

const FAILURE_KEYS = ["incorrectpasswordshort", "invalidstatus", "subnetwrong", "attendance_no_status", "preventsharederror"];

/** The app's templates hold translation placeholders; keep their key so the text stays readable. */
export function attendanceHtmlToText(html: string): string {
  return htmlToText(html.replace(/\{\{\s*'plugin\.mod_attendance\.(\w+)'\s*\|\s*translate\s*\}\}/g, "$1: "))
    .replace(/:\s*\n\s*/g, ": ")
    .replace(/\n{2,}/g, "\n");
}

/** Session ids the student can still mark, as rendered in the activity view. */
export function openSessionIds(html: string): number[] {
  return [...new Set([...html.matchAll(/sessid\W{0,4}(\d+)/g)].map((m) => Number(m[1])))];
}

export function failureKey(html: string): string | undefined {
  return FAILURE_KEYS.find((key) => html.includes(key));
}

async function mobileContent(method: string, args: Record<string, string | number>): Promise<string> {
  const res = await callMoodleFunction<MobileContent>("tool_mobile_get_content", {
    component: "mod_attendance",
    method,
    args: Object.entries(args).map(([name, value]) => ({ name, value: String(value) })),
  });
  return res.templates.map((t) => t.html).join("\n");
}

export function registerAttendanceTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_attendance",
    {
      title: "Attendance record",
      description:
        "Returns your attendance summary for each Attendance activity (sessions taken, points and " +
        "percentage) and the ids of sessions currently open for self-marking. Without courseid, checks " +
        "this semester's courses. Requires the Attendance plugin (mod_attendance) on the site.",
      annotations: READ_ONLY,
      inputSchema: {
        courseid: z.number().optional().describe("Course ID. Omit for this semester's courses."),
      },
    },
    async ({ courseid }) => {
      const ids = courseid ? [courseid] : (await getCurrentCourses()).map((c) => c.id);
      const results = await Promise.all(
        ids.map(async (id) => {
          const sections = await callMoodleFunction<CourseSection[]>("core_course_get_contents", { courseid: id });
          const activities = sections.flatMap((s) => s.modules).filter((m) => m.modname === "attendance");
          return Promise.all(
            activities.map(async (m) => {
              const html = await mobileContent("mobile_view_activity", { cmid: m.id, courseid: id });
              return { courseid: id, cmid: m.id, name: m.name, openSessionIds: openSessionIds(html), summary: attendanceHtmlToText(html) };
            })
          );
        })
      );
      const list = results.flat();
      const text = list.length ? JSON.stringify(list, null, 2) : "No Attendance activities found in these courses.";
      return { content: [{ type: "text", text }] };
    }
  );

  server.registerTool(
    "moodle_mark_attendance",
    {
      title: "Mark my attendance",
      description:
        "WRITES to Moodle: records your own attendance in an open self-marking session, exactly as the " +
        "Moodle app does. Only call this when the user explicitly asks to mark attendance for a specific " +
        "session. Without statusid it only shows the form (available statuses and whether a password is " +
        "needed) and records nothing. Get cmid and sessid from moodle_get_attendance. The server enforces " +
        "the teacher's rules (time window, password, network).",
      inputSchema: {
        courseid: z.number().describe("Course ID"),
        cmid: z.number().describe("Attendance activity cmid"),
        sessid: z.number().describe("Session id from openSessionIds"),
        statusid: z.number().optional().describe("Status id to record (from the form). Omit to only see the form."),
        password: z.string().optional().describe("Session password, if the teacher set one"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ courseid, cmid, sessid, statusid, password }) => {
      if (statusid === undefined) {
        // appversioncode >= 44000 selects the plugin's current template.
        const form = await mobileContent("mobile_user_form", { cmid, courseid, sessid, appversioncode: 44000 });
        const text = `Nothing recorded yet. Form for session ${sessid}:\n\n${attendanceHtmlToText(form)}\n\nForm markup (status ids are the option values):\n${form}`;
        return { content: [{ type: "text", text }] };
      }

      const html = await mobileContent("mobile_view_activity", {
        cmid,
        courseid,
        sessid,
        status: statusid,
        studentpass: password ?? "",
      });
      const failure = failureKey(html);
      if (failure) {
        return { isError: true, content: [{ type: "text", text: `Attendance was not recorded (${failure}).\n\n${attendanceHtmlToText(html)}` }] };
      }
      const stillOpen = openSessionIds(html).includes(sessid);
      const text = stillOpen
        ? `Moodle did not confirm the mark: session ${sessid} is still open. Check the status id and password.\n\n${attendanceHtmlToText(html)}`
        : `Attendance recorded for session ${sessid}.\n\n${attendanceHtmlToText(html)}`;
      return { isError: stillOpen, content: [{ type: "text", text }] };
    }
  );
}
