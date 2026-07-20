import { config } from "dotenv";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { projectRoot } from "./env.js";
import { clearToken } from "./auth/secretStore.js";
import { startBrowserLogin } from "./auth/sso.js";
import { callMoodleFunction, getCurrentUserId, getEnrolledCourses, resetSession } from "./moodle/client.js";

config({ path: path.join(projectRoot, ".env") });

const server = new McpServer({
  name: "moodle-mcp",
  version: "0.1.0",
});

server.registerTool(
  "moodle_whoami",
  {
    title: "Check the Moodle connection",
    description: "Confirms authentication and returns basic info about the logged-in Moodle user.",
    inputSchema: {},
  },
  async () => {
    const info = await callMoodleFunction("core_webservice_get_site_info");
    return { content: [{ type: "text", text: JSON.stringify(info, null, 2) }] };
  }
);

server.registerTool(
  "moodle_list_courses",
  {
    title: "List the student's courses",
    description: "Returns the courses the authenticated user is enrolled in.",
    inputSchema: {},
  },
  async () => {
    const courses = await getEnrolledCourses();
    return { content: [{ type: "text", text: JSON.stringify(courses, null, 2) }] };
  }
);

server.registerTool(
  "moodle_get_course_contents",
  {
    title: "Course content/lessons",
    description: "Returns the sections, lessons, materials and activities of a specific Moodle course.",
    inputSchema: {
      courseid: z.number().describe("Numeric course ID (obtained via moodle_list_courses)"),
    },
  },
  async ({ courseid }) => {
    const contents = await callMoodleFunction("core_course_get_contents", { courseid });
    return { content: [{ type: "text", text: JSON.stringify(contents, null, 2) }] };
  }
);

server.registerTool(
  "moodle_get_grades",
  {
    title: "Student grades",
    description:
      "Returns the user's grades. Without courseid, returns the overall summary across all courses; " +
      "with courseid, returns the per-item breakdown for that course.",
    inputSchema: {
      courseid: z
        .number()
        .optional()
        .describe("Course ID for a per-item breakdown. Omit for the overall summary."),
    },
  },
  async ({ courseid }) => {
    const userid = await getCurrentUserId();
    const result = courseid
      ? await callMoodleFunction("gradereport_user_get_grade_items", { courseid, userid })
      : await callMoodleFunction("gradereport_overview_get_course_grades", { userid });
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  "moodle_get_assignments",
  {
    title: "Assignments",
    description:
      "Returns the assignments for the given courses, including due dates. " +
      "Without courseids, searches across all enrolled courses.",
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
    const params: Record<string, string> = {};
    ids.forEach((id, i) => {
      params[`courseids[${i}]`] = String(id);
    });
    const result = await callMoodleFunction("mod_assign_get_assignments", params);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  "moodle_get_calendar_events",
  {
    title: "Calendar events",
    description:
      "Returns upcoming calendar events (exams, due dates, special classes) across all enrolled courses, " +
      "sorted by time.",
    inputSchema: {
      timestart: z
        .number()
        .optional()
        .describe("Unix timestamp (seconds) to start from. Defaults to now."),
      timeend: z.number().optional().describe("Unix timestamp (seconds) to end at. Omit for no upper bound."),
      limit: z.number().optional().describe("Max number of events to return. Defaults to 20."),
    },
  },
  async ({ timestart, timeend, limit }) => {
    const result = await callMoodleFunction("core_calendar_get_action_events_by_timesort", {
      timesortfrom: timestart,
      timesortto: timeend,
      limitnum: limit ?? 20,
    });
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  "moodle_get_course_completion",
  {
    title: "Course completion status",
    description:
      "Returns the overall completion percentage and remaining criteria for a course. " +
      "Note: some institutions disable this report for students (Moodle returns a " +
      "'cannotviewreport' error in that case) — moodle_get_activities_completion is a " +
      "more reliable per-activity alternative.",
    inputSchema: {
      courseid: z.number().describe("Numeric course ID (obtained via moodle_list_courses)"),
    },
  },
  async ({ courseid }) => {
    const userid = await getCurrentUserId();
    const result = await callMoodleFunction("core_completion_get_course_completion_status", {
      courseid,
      userid,
    });
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  "moodle_get_activities_completion",
  {
    title: "Activity completion status",
    description:
      "Returns the completion status (completed, pending, not started) of each trackable " +
      "activity in a course. Empty results mean the course doesn't have activity completion " +
      "tracking enabled, not that something is broken.",
    inputSchema: {
      courseid: z.number().describe("Numeric course ID (obtained via moodle_list_courses)"),
    },
  },
  async ({ courseid }) => {
    const userid = await getCurrentUserId();
    const result = await callMoodleFunction("core_completion_get_activities_completion_status", {
      courseid,
      userid,
    });
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  "moodle_login",
  {
    title: "Log in to Moodle via the browser",
    description:
      "Opens the browser to (re)authenticate with Moodle (SSO flow). " +
      "Usually not needed manually: the other tools trigger this on their own " +
      "when the token expires. Use it to force a renewal.",
    inputSchema: {},
  },
  async () => {
    await startBrowserLogin();
    return { content: [{ type: "text", text: "Login complete, token saved securely (DPAPI)." }] };
  }
);

server.registerTool(
  "moodle_logout",
  {
    title: "Log out and clear the saved Moodle token",
    description:
      "Deletes the encrypted token saved on this machine and clears the current session. " +
      "The next tool call (or moodle_login) will trigger a fresh browser login.",
    inputSchema: {},
  },
  async () => {
    clearToken();
    resetSession();
    return { content: [{ type: "text", text: "Logged out. The saved token was deleted." }] };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal error in moodle-mcp:", err);
  process.exit(1);
});
