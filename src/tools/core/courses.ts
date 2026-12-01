import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getMoodleUrl } from "../../env.js";
import { callMoodleFunction, getEnrolledCourses } from "../../moodle/client.js";
import { htmlToText } from "../../moodle/text.js";

export interface CourseModuleContent {
  type?: string;
  filename?: string;
  fileurl?: string;
  filesize?: number;
  mimetype?: string;
}

export interface CourseModule {
  id: number;
  instance?: number;
  name: string;
  modname: string;
  url?: string;
  description?: string;
  dates?: Array<{ label: string; timestamp: number }>;
  contents?: CourseModuleContent[];
}

export interface CourseSection {
  id: number;
  name: string;
  summary?: string;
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

interface CourseByField {
  id: number;
  fullname: string;
  shortname: string;
  categoryname?: string;
  summary?: string;
  contacts?: Array<{ id: number; fullname: string }>;
  startdate?: number;
  enddate?: number;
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
      description:
        "Returns the courses the authenticated user is enrolled in, including past ones " +
        "(compare startdate/enddate with today to tell the current semester apart).",
      inputSchema: {},
    },
    async () => {
      const courses = await getEnrolledCourses();
      return { content: [{ type: "text", text: JSON.stringify(courses, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_course_info",
    {
      title: "Course info and teachers",
      description:
        "Returns a course's name, category, summary/syllabus text, start and end dates, and its " +
        "teachers (course contacts).",
      inputSchema: {
        courseid: z.number().describe("Numeric course ID (obtained via moodle_list_courses)"),
      },
    },
    async ({ courseid }) => {
      const result = await callMoodleFunction<{ courses: CourseByField[] }>("core_course_get_courses_by_field", {
        field: "id",
        value: courseid,
      });
      const course = result.courses[0];
      if (!course) throw new Error(`Course ${courseid} not found or not visible to you.`);
      const info = {
        id: course.id,
        fullname: course.fullname,
        shortname: course.shortname,
        category: course.categoryname,
        teachers: (course.contacts ?? []).map((c) => c.fullname),
        startdate: course.startdate,
        enddate: course.enddate,
        url: `${getMoodleUrl()}/course/view.php?id=${course.id}`,
        summary: htmlToText(course.summary ?? ""),
      };
      return { content: [{ type: "text", text: JSON.stringify(info, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_course_contents",
    {
      title: "Course content/lessons",
      description:
        "Returns the sections, lessons, materials and activities of a specific Moodle course. Each " +
        "module's id is its cmid: pass it to moodle_read_activity to read that item.",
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
        "their URLs. To read a file's contents, pass its url to moodle_read_file. " +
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
