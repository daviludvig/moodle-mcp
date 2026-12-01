import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractText } from "unpdf";
import { z } from "zod";
import {
  callMoodleFunction,
  downloadMoodleFile,
  getCurrentCourses,
  getEnrolledCourses,
} from "../../moodle/client.js";
import { htmlToText, normalizeForSearch, safeFileName } from "../../moodle/text.js";
import { extractModuleFiles, type CourseSection } from "./courses.js";

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

const MAX_TEXT_CHARS = 100_000;
const MAX_FILES_READ_PER_ACTIVITY = 30;
const MAX_SEARCH_HITS = 50;
const FORUM_DISCUSSIONS_SEARCHED = 100;
const TEMP_DIR = path.join(os.tmpdir(), "moodle-mcp");

/** Windows-safe local file name for a Moodle file URL. */
export function fileNameFromUrl(fileurl: string): string {
  const last = new URL(fileurl).pathname.split("/").pop() || "file";
  try {
    return safeFileName(decodeURIComponent(last));
  } catch {
    return safeFileName(last);
  }
}

function truncate(text: string): string {
  return text.length > MAX_TEXT_CHARS
    ? `${text.slice(0, MAX_TEXT_CHARS)}\n\n[truncated: showing ${MAX_TEXT_CHARS} of ${text.length} characters]`
    : text;
}

/** Downloads one Moodle file and turns it into something the model can read. */
async function readFileContent(fileurl: string): Promise<Content[]> {
  const { bytes, contentType } = await downloadMoodleFile(fileurl);
  const name = fileNameFromUrl(fileurl);
  const localPath = path.join(TEMP_DIR, name);
  fs.mkdirSync(TEMP_DIR, { recursive: true });
  fs.writeFileSync(localPath, bytes);
  const saved = `Saved to: ${localPath}`;

  if (contentType.includes("pdf")) {
    // pdf.js takes ownership of the buffer, so hand it a copy.
    const { totalPages, text } = await extractText(bytes.slice(), { mergePages: false });
    const body = text.map((page, i) => `--- Page ${i + 1} ---\n${page}`).join("\n\n");
    const note = text.join("").trim()
      ? ""
      : "\nNo text layer found (probably a scanned PDF): open the saved file to read it as images.";
    return [{ type: "text", text: `${name}\n${saved}\nPages: ${totalPages}${note}\n\n${truncate(body)}` }];
  }
  if (contentType.startsWith("image/")) {
    return [
      { type: "text", text: `${name}\n${saved}` },
      { type: "image", data: Buffer.from(bytes).toString("base64"), mimeType: contentType.split(";")[0] },
    ];
  }
  // Page and Book chapters come as index.html with no reliable content type.
  if (contentType.includes("html") || /\.html?$/i.test(name)) {
    return [{ type: "text", text: `${name}\n\n${truncate(htmlToText(new TextDecoder().decode(bytes)))}` }];
  }
  if (/^text\/|json|xml|csv/.test(contentType)) {
    return [{ type: "text", text: `${name}\n${saved}\n\n${truncate(new TextDecoder().decode(bytes))}` }];
  }
  return [
    { type: "text", text: `${name}\n${saved}\nType: ${contentType}. This format can't be read inline; open the saved file.` },
  ];
}

export interface MaterialHit {
  courseid: number;
  course: string;
  section: string;
  cmid: number;
  name: string;
  type: string;
  files: Array<{ filename?: string; url: string }>;
}

/** Every query word must appear in the item's section, name, description or file names. */
export function searchCourseContents(
  course: { id: number; fullname: string },
  sections: CourseSection[],
  query: string
): MaterialHit[] {
  const terms = normalizeForSearch(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  const hits: MaterialHit[] = [];
  for (const section of sections) {
    for (const mod of section.modules) {
      const haystack = normalizeForSearch(
        [
          section.name,
          htmlToText(section.summary ?? ""),
          mod.name,
          htmlToText(mod.description ?? ""),
          ...(mod.contents ?? []).map((f) => f.filename ?? ""),
        ].join(" ")
      );
      if (!terms.every((t) => haystack.includes(t))) continue;
      hits.push({
        courseid: course.id,
        course: course.fullname,
        section: section.name,
        cmid: mod.id,
        name: mod.name,
        type: mod.modname,
        files: (mod.contents ?? []).flatMap((f) => (f.fileurl ? [{ filename: f.filename, url: f.fileurl }] : [])),
      });
    }
  }
  return hits;
}

export interface ForumHit {
  courseid: number;
  forum: string;
  forumCmid: number;
  discussionid: number;
  subject: string;
  author?: string;
  posted: string;
  excerpt: string;
}

interface ForumDiscussion {
  discussion: number;
  subject: string;
  message: string;
  userfullname?: string;
  created: number;
}

/** ~200 characters of `text` around the first query word found in it. */
export function excerptAround(text: string, terms: string[]): string {
  const normalized = normalizeForSearch(text);
  const at = Math.max(0, Math.min(...terms.map((t) => normalized.indexOf(t)).filter((i) => i >= 0)));
  const start = Math.max(0, at - 80);
  const end = Math.min(text.length, at + 120);
  return `${start > 0 ? "..." : ""}${text.slice(start, end).replace(/\s+/g, " ").trim()}${end < text.length ? "..." : ""}`;
}

/** Discussions whose subject plus opening post contain every query word. */
export function searchDiscussions(
  forum: { course: number; name: string; cmid: number },
  discussions: ForumDiscussion[],
  query: string
): ForumHit[] {
  const terms = normalizeForSearch(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  return discussions.flatMap((d) => {
    const text = `${d.subject}\n${htmlToText(d.message)}`;
    const haystack = normalizeForSearch(text);
    if (!terms.every((t) => haystack.includes(t))) return [];
    return [
      {
        courseid: forum.course,
        forum: forum.name,
        forumCmid: forum.cmid,
        discussionid: d.discussion,
        subject: d.subject,
        author: d.userfullname,
        posted: new Date(d.created * 1000).toISOString(),
        excerpt: excerptAround(text, terms),
      },
    ];
  });
}

/** Appends " (2)", " (3)"... until the path is not taken by an earlier file of this run. */
export function uniquePath(target: string, used: Set<string>): string {
  let candidate = target;
  const ext = path.extname(target);
  const base = target.slice(0, target.length - ext.length);
  for (let i = 2; used.has(candidate.toLowerCase()); i++) candidate = `${base} (${i})${ext}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

interface AssignDetail {
  id: number;
  cmid: number;
  intro?: string;
  introattachments?: Array<{ filename: string; fileurl: string }>;
  duedate?: number;
  cutoffdate?: number;
  grade?: number;
}

interface SubmissionStatusDetail {
  lastattempt?: { submission?: { status?: string; timemodified?: number }; gradingstatus?: string };
  feedback?: unknown;
}

const toDate = (seconds: number) => new Date(seconds * 1000).toISOString();

async function describeAssignment(courseid: number, cmid: number): Promise<string> {
  const res = await callMoodleFunction<{ courses: Array<{ assignments: AssignDetail[] }> }>(
    "mod_assign_get_assignments",
    { courseids: [courseid] }
  );
  const assign = res.courses.flatMap((c) => c.assignments).find((a) => a.cmid === cmid);
  if (!assign) return "";
  const status = await callMoodleFunction<SubmissionStatusDetail>("mod_assign_get_submission_status", {
    assignid: assign.id,
  });
  const lines = [
    `Assignment id: ${assign.id}`,
    assign.duedate ? `Due: ${toDate(assign.duedate)}` : "Due: no due date",
    assign.cutoffdate ? `Cut-off (no submissions after): ${toDate(assign.cutoffdate)}` : "",
    `Your submission: ${status.lastattempt?.submission?.status ?? "new"}`,
    status.lastattempt?.gradingstatus ? `Grading: ${status.lastattempt.gradingstatus}` : "",
    assign.intro ? `\nStatement:\n${htmlToText(assign.intro)}` : "",
    ...(assign.introattachments ?? []).map((f) => `Attached file: ${f.filename} -> moodle_read_file(${f.fileurl})`),
    status.feedback ? `\nTeacher feedback:\n${JSON.stringify(status.feedback, null, 2)}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

export function registerFileTools(server: McpServer): void {
  server.registerTool(
    "moodle_read_file",
    {
      title: "Read a course file (PDF, text, image)",
      description:
        "Downloads a file from Moodle and returns its contents: the text of a PDF (page by page), " +
        "the text of HTML/plain-text/CSV files, or the image itself. Other formats (Word, PowerPoint, " +
        "zip) are saved locally and the path is returned. Get file URLs from moodle_get_module_files, " +
        "moodle_search_materials or moodle_get_course_contents.",
      inputSchema: {
        fileurl: z.string().url().describe("A file URL returned by Moodle (fileurl field)"),
      },
    },
    async ({ fileurl }) => ({ content: await readFileContent(fileurl) })
  );

  server.registerTool(
    "moodle_read_activity",
    {
      title: "Read any course item",
      description:
        "Reads one item from a course page by its cmid and returns everything useful in one go: " +
        "Page and Book text, Label text, the content of a File resource (PDF text), Folder and URL " +
        "links, and for an Assignment its statement, attachments, due date, your submission status " +
        "and the teacher's feedback. Get cmids from moodle_get_course_contents or moodle_search_materials.",
      inputSchema: {
        courseid: z.number().describe("Course ID"),
        cmid: z.number().describe("The item's course module id (the module 'id' in course contents)"),
      },
    },
    async ({ courseid, cmid }) => {
      const sections = await callMoodleFunction<CourseSection[]>("core_course_get_contents", { courseid });
      const section = sections.find((s) => s.modules.some((m) => m.id === cmid));
      const mod = section?.modules.find((m) => m.id === cmid);
      if (!section || !mod) throw new Error(`Item ${cmid} not found in course ${courseid}.`);

      const header = [
        `# ${mod.name}`,
        `Type: ${mod.modname} (instance id ${mod.instance}) · Section: ${section.name}`,
        mod.url ? `Open in browser: ${mod.url}` : "",
        ...(mod.dates ?? []).map((d) => `${d.label} ${toDate(d.timestamp)}`),
        mod.description ? `\n${htmlToText(mod.description)}` : "",
      ];
      const out: Content[] = [{ type: "text", text: header.filter(Boolean).join("\n") }];

      if (mod.modname === "assign") {
        const details = await describeAssignment(courseid, cmid);
        if (details) out.push({ type: "text", text: details });
      }

      const files = (mod.contents ?? []).filter((f) => f.fileurl);
      const readable =
        mod.modname === "page" || mod.modname === "book"
          ? files.filter((f) => f.type === "file" && /\.html?$/i.test(f.filename ?? ""))
          : mod.modname === "resource"
            ? files.filter((f) => f.type === "file")
            : [];
      for (const f of readable.slice(0, MAX_FILES_READ_PER_ACTIVITY)) {
        out.push(...(await readFileContent(f.fileurl as string)));
      }
      const listed = files.filter((f) => !readable.slice(0, MAX_FILES_READ_PER_ACTIVITY).includes(f));
      if (listed.length > 0) {
        const lines = listed.map((f) =>
          f.type === "url" ? `Link: ${f.filename} -> ${f.fileurl}` : `File: ${f.filename} -> moodle_read_file(${f.fileurl})`
        );
        out.push({ type: "text", text: lines.join("\n") });
      }
      return { content: out };
    }
  );

  server.registerTool(
    "moodle_search_materials",
    {
      title: "Search course materials and forums",
      description:
        "Finds course items (files, pages, assignments, links, any activity) whose section, name, " +
        "description or file names contain all the given words, and forum discussions (announcements " +
        "included) whose subject or opening post contains them, with an excerpt. Ignores case and " +
        "accents. Searches this semester's courses unless courseids or all_courses is given. Use it " +
        "for 'find the slides about recursion', 'week 3 material' or 'where did the teacher talk about X'. " +
        "It does not look inside file contents: read the likely files with moodle_read_activity for that.",
      inputSchema: {
        query: z.string().min(1).describe("Words to look for, e.g. 'lista 2' or 'grafos slides'"),
        courseids: z.array(z.number()).optional().describe("Restrict to these course IDs"),
        all_courses: z.boolean().optional().describe("Also search past semesters. Defaults to false."),
      },
    },
    async ({ query, courseids, all_courses }) => {
      const enrolled = await getEnrolledCourses();
      const courses = courseids?.length
        ? enrolled.filter((c) => courseids.includes(c.id))
        : all_courses
          ? enrolled
          : await getCurrentCourses();

      const results = await Promise.all(
        courses.map(async (c) => {
          const sections = await callMoodleFunction<CourseSection[]>("core_course_get_contents", { courseid: c.id });
          return searchCourseContents({ id: c.id, fullname: String(c.fullname ?? c.id) }, sections, query);
        })
      );
      const materials = results.flat();

      // shortcut: only each discussion's opening post is searched (replies would cost one call per
      // discussion); upgrade to mod_forum_get_discussion_posts if replies matter.
      const forums = courses.length
        ? await callMoodleFunction<Array<{ id: number; course: number; name: string; cmid: number }>>(
            "mod_forum_get_forums_by_courses",
            { courseids: courses.map((c) => c.id) }
          )
        : [];
      const forumResults = await Promise.all(
        forums.map(async (f) => {
          const res = await callMoodleFunction<{ discussions: ForumDiscussion[] }>("mod_forum_get_forum_discussions", {
            forumid: f.id,
            sortorder: -1,
            page: 0,
            perpage: FORUM_DISCUSSIONS_SEARCHED,
          });
          return searchDiscussions(f, res.discussions, query);
        })
      );
      const forumPosts = forumResults.flat();

      if (materials.length + forumPosts.length === 0) {
        const text = `Nothing matched "${query}" in ${courses.length} course(s). Try fewer or different words, or all_courses: true.`;
        return { content: [{ type: "text", text }] };
      }
      const more = (n: number) => (n > MAX_SEARCH_HITS ? `${n - MAX_SEARCH_HITS} more: narrow the query` : undefined);
      const result = {
        materials: materials.slice(0, MAX_SEARCH_HITS),
        moreMaterials: more(materials.length),
        forumPosts: forumPosts.slice(0, MAX_SEARCH_HITS),
        moreForumPosts: more(forumPosts.length),
      };
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_download_course_files",
    {
      title: "Download all files of a course",
      description:
        "Saves every file of a course (PDFs, slides, folder contents, pages) to a local folder, one " +
        "subfolder per section. Defaults to Downloads\\Moodle\\<course short name>. Returns the folder and " +
        "what was saved.",
      inputSchema: {
        courseid: z.number().describe("Course ID"),
        folder: z.string().optional().describe("Destination folder. Omit for Downloads\\Moodle\\<course>."),
      },
    },
    async ({ courseid, folder }) => {
      const sections = await callMoodleFunction<CourseSection[]>("core_course_get_contents", { courseid });
      const course = (await getEnrolledCourses()).find((c) => c.id === courseid);
      const root =
        folder ?? path.join(os.homedir(), "Downloads", "Moodle", safeFileName(String(course?.shortname ?? courseid)));

      const used = new Set<string>();
      const saved: string[] = [];
      const failed: string[] = [];
      const links: string[] = [];
      for (const f of extractModuleFiles(sections)) {
        if (!f.url) continue;
        if (f.moduleType === "url") {
          links.push(`${f.module}: ${f.url}`);
          continue;
        }
        const fileName = f.filename === "index.html" ? `${f.module}.html` : (f.filename ?? fileNameFromUrl(f.url));
        const target = uniquePath(path.join(root, safeFileName(f.section || "General"), safeFileName(fileName)), used);
        try {
          const { bytes } = await downloadMoodleFile(f.url);
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, bytes);
          saved.push(path.relative(root, target));
        } catch (err) {
          failed.push(`${fileName}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      const report = [
        `Folder: ${root}`,
        `Saved ${saved.length} file(s):`,
        ...saved.map((s) => `  ${s}`),
        failed.length ? `\nFailed (${failed.length}):\n${failed.map((s) => `  ${s}`).join("\n")}` : "",
        links.length ? `\nExternal links (not downloaded):\n${links.map((s) => `  ${s}`).join("\n")}` : "",
      ];
      return { content: [{ type: "text", text: report.filter(Boolean).join("\n") }] };
    }
  );
}
