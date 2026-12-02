import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getMoodleUrl } from "../../env.js";
import { callMoodleFunction, getEnrolledCourses } from "../../moodle/client.js";
import { htmlToText, linkedMaterial } from "../../moodle/text.js";
import { json, pick, READ_ONLY } from "../result.js";

export interface CourseModuleContent {
  type?: string;
  filename?: string;
  fileurl?: string;
  filesize?: number;
  mimetype?: string;
  timemodified?: number;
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

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}...` : text);
const MAX_FILES_LISTED_PER_ITEM = 15;

/**
 * The course page as a compact outline: sections, then each item's name, type, cmid, a short
 * description and its files. Enough for the model to tell, by meaning and in any language, which
 * items probably hold an answer, without the size of core_course_get_contents' raw JSON.
 */
export function courseOutline(sections: CourseSection[]): string {
  const lines: string[] = [];
  for (const section of sections) {
    lines.push(`## ${htmlToText(section.name) || "(untitled section)"} (section ${section.id})`);
    const summary = htmlToText(section.summary ?? "").replace(/\s+/g, " ");
    if (summary) lines.push(clip(summary, 300));
    for (const url of linkedMaterial(section.summary ?? "")) lines.push(`- link: ${url}`);
    for (const mod of section.modules) {
      const description = htmlToText(mod.description ?? "").replace(/\s+/g, " ");
      lines.push(`- ${htmlToText(mod.name)} [${mod.modname}, cmid ${mod.id}]${description ? `: ${clip(description, 200)}` : ""}`);
      for (const url of linkedMaterial(mod.description ?? "")) lines.push(`  - link: ${url}`);
      const files = (mod.contents ?? []).filter((f) => f.fileurl);
      for (const f of files.slice(0, MAX_FILES_LISTED_PER_ITEM)) {
        const size = f.filesize ? ` (${Math.max(1, Math.round(f.filesize / 1024))} KB)` : "";
        lines.push(f.type === "url" ? `  - link: ${f.fileurl}` : `  - ${f.filename}${size}: ${f.fileurl}`);
      }
      if (files.length > MAX_FILES_LISTED_PER_ITEM) {
        lines.push(`  - ...and ${files.length - MAX_FILES_LISTED_PER_ITEM} more files (moodle_get_module_files)`);
      }
    }
    lines.push("");
  }
  return lines.join("\n").trim();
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

const COURSE_FIELDS = "id shortname fullname startdate enddate progress completed lastaccess hidden isfavourite".split(" ");

export function registerCourseTools(server: McpServer): void {
  server.registerTool(
    "moodle_whoami",
    {
      title: "Check the Moodle connection",
      description: "Confirms authentication and returns basic info about the logged-in Moodle user.",
      annotations: READ_ONLY,
      inputSchema: {},
    },
    async () => {
      // Only these fields: the rest includes userprivateaccesskey, a secret that opens the user's files.
      const { userid, username, fullname, sitename, siteurl, release } =
        await callMoodleFunction<Record<string, unknown>>("core_webservice_get_site_info");
      const info = { userid, username, fullname, sitename, siteurl, release };
      return json(info);
    }
  );

  server.registerTool(
    "moodle_list_courses",
    {
      title: "List the student's courses",
      description:
        "Returns the courses the authenticated user is enrolled in, including past ones " +
        "(compare startdate/enddate with today to tell the current semester apart).",
      annotations: READ_ONLY,
      inputSchema: {},
    },
    async () => {
      const courses = await getEnrolledCourses();
      return json(courses.map((c) => pick(c, COURSE_FIELDS)));
    }
  );

  server.registerTool(
    "moodle_get_course_info",
    {
      title: "Course info and teachers",
      description:
        "Returns a course's name, category, summary/syllabus text, start and end dates, and its " +
        "teachers (course contacts).",
      annotations: READ_ONLY,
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
      return json(info);
    }
  );

  server.registerTool(
    "moodle_get_course_contents",
    {
      title: "Course content/lessons",
      description:
        "Outline of a course page: every section and item (name, type, cmid, short description) " +
        "and their files with URLs. Use it to answer questions about how a course works (grading, " +
        "exam dates, rules, bibliography...): judge from the names and sections which documents " +
        "probably hold the answer (a syllabus, a schedule, a first-day slide deck, in whatever " +
        "language the course uses), then read them with moodle_read_activity (cmid) or " +
        "moodle_read_file (url).",
      annotations: READ_ONLY,
      inputSchema: {
        courseid: z.number().describe("Numeric course ID (obtained via moodle_list_courses)"),
      },
    },
    async ({ courseid }) => {
      const sections = await callMoodleFunction<CourseSection[]>("core_course_get_contents", { courseid });
      return { content: [{ type: "text", text: courseOutline(sections) }] };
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
      annotations: READ_ONLY,
      inputSchema: {
        courseid: z.number().describe("Numeric course ID (obtained via moodle_list_courses)"),
        sectionid: z.number().optional().describe("Restrict to a single section ID. Omit for the whole course."),
      },
    },
    async ({ courseid, sectionid }) => {
      const sections = await callMoodleFunction<CourseSection[]>("core_course_get_contents", { courseid });
      const files = extractModuleFiles(sections, sectionid);
      return json(files);
    }
  );
}
