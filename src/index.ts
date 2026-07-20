import { config } from "dotenv";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { projectRoot } from "./env.js";
import { callMoodleFunction, getCurrentUserId } from "./moodle/client.js";
import { startBrowserLogin } from "./auth/sso.js";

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
    const userid = await getCurrentUserId();
    const courses = await callMoodleFunction("core_enrol_get_users_courses", { userid });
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
      const userid = await getCurrentUserId();
      const courses = await callMoodleFunction<Array<{ id: number }>>(
        "core_enrol_get_users_courses",
        { userid }
      );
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

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal error in moodle-mcp:", err);
  process.exit(1);
});
