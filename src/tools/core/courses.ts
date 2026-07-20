import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getEnrolledCourses } from "../../moodle/client.js";

interface CourseModuleContent {
  filename?: string;
  fileurl?: string;
  filesize?: number;
}

interface CourseModule {
  name: string;
  modname: string;
  contents?: CourseModuleContent[];
}

interface CourseSection {
  id: number;
  name: string;
  modules: CourseModule[];
}

export interface ModuleFileEntry {
  section: string;
  module: string;
  moduleType: string;
  filename?: string;
  url?: string;
  size?: number;
}

/** Pure extraction/filter logic, kept separate from the network call so it's unit-testable. */
export function extractModuleFiles(sections: CourseSection[], sectionid?: number): ModuleFileEntry[] {
  const files: ModuleFileEntry[] = [];
  for (const section of sections) {
    if (sectionid !== undefined && section.id !== sectionid) continue;
    for (const mod of section.modules) {
      for (const file of mod.contents ?? []) {
        if (!file.fileurl) continue;
        files.push({
          section: section.name,
          module: mod.name,
          moduleType: mod.modname,
          filename: file.filename,
          url: file.fileurl,
          size: file.filesize,
        });
      }
    }
  }
  return files;
}

export function registerCourseTools(server: McpServer): void {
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
    "moodle_get_module_files",
    {
      title: "Files attached to course modules",
      description:
        "Returns downloadable files (slides, PDFs, resources, folder contents) from a course, with " +
        "direct URLs. Note: the URLs require Moodle web service authentication to actually download " +
        "(a bare fetch/browser open without a valid session or token will get a 403). " +
        "Optionally scoped to a single section.",
      inputSchema: {
        courseid: z.number().describe("Numeric course ID (obtained via moodle_list_courses)"),
        sectionid: z.number().optional().describe("Restrict to a single section ID. Omit for the whole course."),
      },
    },
    async ({ courseid, sectionid }) => {
      const sections = await callMoodleFunction<CourseSection[]>("core_course_get_contents", { courseid });
      const files = extractModuleFiles(sections, sectionid);
      return { content: [{ type: "text", text: JSON.stringify(files, null, 2) }] };
    }
  );
}
