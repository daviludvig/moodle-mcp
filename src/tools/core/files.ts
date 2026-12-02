import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { getMoodleUrl } from "../../env.js";
import { parseGoogleLink } from "../../google/drive.js";
import { cached } from "../../moodle/cache.js";
import {
  callMoodleFunction,
  downloadMoodleFile,
  getCurrentCourses,
  getEnrolledCourses,
} from "../../moodle/client.js";
import { decodeText, documentKind, documentPages, pdfPages, type DocumentKind } from "../../moodle/documents.js";
import { excerptAround, findMatch, normalizeForSearch, parseQuery } from "../../moodle/search.js";
import { htmlToText, safeFileName } from "../../moodle/text.js";
import { extractModuleFiles, type CourseSection } from "./courses.js";
import { json, READ_ONLY } from "../result.js";

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

const MAX_TEXT_CHARS = 100_000;
const MAX_FILES_READ_PER_ACTIVITY = 30;
const MAX_SEARCH_HITS = 50;
const FORUM_DISCUSSIONS_SEARCHED = 100;
const MAX_FILE_BYTES_SEARCHED = 25 * 1024 * 1024;
// Stay under the clients' tool timeouts (Codex: 60 s); what's left is read on the next call.
const SEARCH_TIME_BUDGET_MS = 35_000;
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

/** What a document's parts are called; the others are one text. */
const UNITS: Partial<Record<DocumentKind, string>> = { pdf: "Page", pptx: "Slide", ppt: "Slide", odp: "Slide", zip: "File" };

/** "120-160" or "120" → the first and last page; the whole document when omitted. */
export function parsePageRange(range?: string): { from: number; to: number } {
  if (!range) return { from: 1, to: Infinity };
  const [from, to = from] = range.split("-").map(Number);
  if (from < 1 || to < from) throw new Error(`Invalid page range "${range}".`);
  return { from, to };
}

/** The parts of a document asked for, up to the limit, saying which they are and how to get the next ones. */
export function partsContent(title: string, unit: string, all: string[], next: (range: string) => string, range?: string): Content[] {
  const { from, to } = parsePageRange(range);
  const pages: string[] = [];
  let chars = 0;
  for (const part of all.slice(from - 1, to)) {
    if (chars >= MAX_TEXT_CHARS) break;
    pages.push(part);
    chars += part.length;
  }
  return pagesContent(title, unit, { pages, total: all.length, from, to }, next);
}

function pagesContent(
  title: string,
  unit: string,
  { pages, total, from, to }: { pages: string[]; total: number; from: number; to: number },
  next: (range: string) => string
): Content[] {
  if (from > total) throw new Error(`${title.split("\n")[0]} has only ${total} ${unit.toLowerCase()}s.`);
  const last = from + pages.length - 1;
  const shown = pages.length < total ? ` (showing ${from}-${last})` : "";
  const more = last < Math.min(to, total) ? `\nThere is more: call ${next(`${last + 1}-${total}`)}` : "";
  const header = `${title}\n${unit}s: ${total}${shown}${more}`;
  if (!pages.join("").trim()) {
    return [{ type: "text", text: `${header}\nNo text found (probably scanned pages or pictures): open the file to see them.` }];
  }
  const body = pages.map((page, i) => `--- ${unit} ${from + i} ---\n${truncate(page)}`).join("\n\n");
  return [{ type: "text", text: `${header}\n\n${body}` }];
}

/** Turns a downloaded file into something the model can read. */
export async function fileContent(
  file: { name: string; contentType: string; bytes: Uint8Array; where: string },
  next: (range: string) => string,
  range?: string
): Promise<Content[]> {
  const { name, contentType, bytes } = file;
  const title = `${name}\n${file.where}`;
  if (contentType.startsWith("image/")) {
    return [
      { type: "text", text: title },
      { type: "image", data: Buffer.from(bytes).toString("base64"), mimeType: contentType.split(";")[0] },
    ];
  }
  // Page and Book chapters come as index.html with no reliable content type, hence the name too.
  const kind = documentKind(contentType, name);
  if (!kind) return [{ type: "text", text: `${title}\nType: ${contentType || "unknown"}. This format can't be read inline; open the file.` }];

  const unit = UNITS[kind];
  if (kind === "pdf" && unit) {
    const { from, to } = parsePageRange(range);
    const { pages, totalPages } = await pdfPages(bytes, { from, to, maxChars: MAX_TEXT_CHARS });
    return pagesContent(title, unit, { pages, total: totalPages, from, to }, next);
  }
  if (unit) return partsContent(title, unit, await documentPages(kind, bytes), next, range);
  const text = kind === "html" ? htmlToText(decodeText(bytes), { links: true }) : (await documentPages(kind, bytes))[0];
  const body = text.trim() ? truncate(text) : "No text found in it: it may only have pictures or equations. Open the file.";
  return [{ type: "text", text: `${title}\n\n${body}` }];
}

async function readFileContent(fileurl: string, range?: string): Promise<Content[]> {
  const { bytes, contentType } = await downloadMoodleFile(fileurl);
  const name = fileNameFromUrl(fileurl);
  const localPath = path.join(TEMP_DIR, name);
  fs.mkdirSync(TEMP_DIR, { recursive: true });
  fs.writeFileSync(localPath, bytes);
  const next = (pages: string) => `moodle_read_file with pages "${pages}" and fileurl ${fileurl}`;
  return fileContent({ name, contentType, bytes, where: `Saved to: ${localPath}` }, next, range);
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

/** Items whose section, name, description or file names contain every word of an alternative. */
export function searchCourseContents(
  course: { id: number; fullname: string },
  sections: CourseSection[],
  query: string,
  anywhere = false
): MaterialHit[] {
  const alternatives = parseQuery(query, anywhere);
  if (alternatives.length === 0) return [];
  const hits: MaterialHit[] = [];
  for (const section of sections) {
    for (const mod of section.modules) {
      const text = [
        htmlToText(section.name),
        htmlToText(section.summary ?? ""),
        htmlToText(mod.name),
        htmlToText(mod.description ?? ""),
        ...(mod.contents ?? []).map((f) => f.filename ?? ""),
      ].join(" ");
      if (!findMatch(text, alternatives)) continue;
      hits.push({
        courseid: course.id,
        course: course.fullname,
        section: htmlToText(section.name),
        cmid: mod.id,
        name: htmlToText(mod.name),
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
  /** Set when the match is in a reply. */
  postid?: number;
  author?: string;
  posted: string;
  excerpt: string;
  /** How many posts of this discussion match, when more than the one shown. */
  matchingPosts?: number;
}

export interface ForumPost {
  id: number;
  subject: string;
  message: string;
  author?: string;
  created: number;
}

export interface ForumDiscussion {
  discussion: number;
  subject: string;
  message: string;
  userfullname?: string;
  created: number;
  numreplies?: number;
  timemodified?: number;
  /** The whole thread, opening post first; filled in for discussions with replies. */
  posts?: ForumPost[];
}

/**
 * Discussions with a post (the opening post, or a reply when `posts` is filled in) whose subject
 * and text contain every word of an alternative. One hit per discussion, preferring a post whose
 * own text matches over one that only matches through its "Re: subject".
 */
export function searchDiscussions(
  forum: { course: number; name: string; cmid: number },
  discussions: ForumDiscussion[],
  query: string,
  anywhere = false
): ForumHit[] {
  const alternatives = parseQuery(query, anywhere);
  if (alternatives.length === 0) return [];
  return discussions.flatMap((d) => {
    const posts = d.posts ?? [
      { id: 0, subject: d.subject, message: d.message, author: d.userfullname, created: d.created },
    ];
    const matching = posts.flatMap((p) => {
      const body = htmlToText(p.message);
      const match = findMatch(`${p.subject}\n${body}`, alternatives);
      return match ? [{ post: p, body, match, inBody: !!findMatch(body, alternatives) }] : [];
    });
    const best = matching.find((m) => m.inBody) ?? matching[0];
    if (!best) return [];
    const isReply = posts.indexOf(best.post) > 0;
    return [
      {
        courseid: forum.course,
        forum: forum.name,
        forumCmid: forum.cmid,
        discussionid: d.discussion,
        subject: d.subject,
        postid: isReply ? best.post.id : undefined,
        author: best.post.author,
        posted: new Date(best.post.created * 1000).toISOString(),
        excerpt: excerptAround(`${best.post.subject}\n${best.body}`, best.match.pattern),
        matchingPosts: matching.length > 1 ? matching.length : undefined,
      },
    ];
  });
}

export interface FileHit {
  courseid: number;
  course: string;
  cmid: number;
  item: string;
  filename: string;
  url: string;
  /** Page (PDF), slide or file (zip) number; absent for single-page documents. */
  page?: number;
  /** The words appear together, as typed: these hits are listed first. */
  exact?: boolean;
  excerpt: string;
}

/**
 * Pages of a document that contain every word of an alternative, with an excerpt. `exact` marks
 * pages where some alternative's words appear together, in order (big books match scattered words).
 */
export function searchPages(
  pages: string[],
  query: string,
  anywhere = false,
  normalized?: string[]
): Array<{ page?: number; exact?: boolean; excerpt: string }> {
  const alternatives = parseQuery(query, anywhere);
  return pages.flatMap((text, i) => {
    const match = findMatch(text, alternatives, normalized?.[i]);
    if (!match) return [];
    return [
      {
        page: pages.length > 1 ? i + 1 : undefined,
        exact: match.exact || undefined,
        excerpt: excerptAround(text, match.pattern),
      },
    ];
  });
}

/**
 * Runs `fn` over `items`, `limit` at a time, starting nothing after `deadline`. Returns how many
 * items were left unstarted.
 */
export async function mapWithin<T>(
  items: T[],
  limit: number,
  deadline: number,
  fn: (item: T) => Promise<void>
): Promise<number> {
  let next = 0;
  const worker = async () => {
    while (next < items.length && Date.now() < deadline) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return items.length - next;
}

interface SearchableFile {
  course: { id: number; fullname: string };
  cmid: number;
  item: string;
  filename: string;
  url: string;
  timemodified?: number;
}

/** Files of a course whose text can be extracted and that aren't too big to download. */
export function searchableFiles(course: { id: number; fullname: string }, sections: CourseSection[]): SearchableFile[] {
  return sections.flatMap((s) =>
    s.modules.flatMap((m) =>
      (m.contents ?? []).flatMap((f) =>
        f.type === "file" &&
        f.fileurl &&
        (f.filesize ?? 0) <= MAX_FILE_BYTES_SEARCHED &&
        documentKind(f.mimetype ?? "", f.filename ?? "")
          ? [{ course, cmid: m.id, item: m.name, filename: f.filename ?? "", url: f.fileurl, timemodified: f.timemodified }]
          : []
      )
    )
  );
}

/** The text of a file, page by page, from the cache when it hasn't changed since; normalizing a book takes a while too. */
function filePages(file: SearchableFile): Promise<{ pages: string[]; normalized: string[] }> {
  return cached(`file4|${file.url}|${file.timemodified ?? ""}`, async () => {
    const { bytes, contentType } = await downloadMoodleFile(file.url);
    const kind = documentKind(contentType, file.filename);
    const pages = kind ? await documentPages(kind, bytes) : [];
    return { pages, normalized: pages.map(normalizeForSearch) };
  });
}

interface DiscussionPost {
  id: number;
  subject: string;
  message: string;
  author?: { fullname?: string };
  timecreated: number;
}

/** A discussion's posts, opening post first, from the cache when no one has posted since. */
function discussionPosts(d: ForumDiscussion): Promise<ForumPost[]> {
  return cached(`discussion|${getMoodleUrl()}|${d.discussion}|${d.timemodified ?? ""}`, async () => {
    const res = await callMoodleFunction<{ posts: DiscussionPost[] }>("mod_forum_get_discussion_posts", {
      discussionid: d.discussion,
      sortby: "created",
      sortdirection: "ASC",
    });
    return res.posts.map((p) => ({
      id: p.id,
      subject: p.subject,
      message: htmlToText(p.message),
      author: p.author?.fullname,
      created: p.timecreated,
    }));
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
    assign.intro ? `\nStatement:\n${htmlToText(assign.intro, { links: true })}` : "",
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
        "PowerPoint, Word, OpenDocument, notebook, code or text file, of the files inside a zip, or the " +
        "image itself. Other formats are saved locally and the path is returned. Get file URLs from moodle_get_module_files, " +
        "moodle_search_materials or moodle_get_course_contents.",
      annotations: READ_ONLY,
      inputSchema: {
        fileurl: z.string().url().describe("A file URL returned by Moodle (fileurl field)"),
        pages: z
          .string()
          .regex(/^\d+(-\d+)?$/)
          .optional()
          .describe("Pages of a PDF, slides of a presentation or files of a zip to read, e.g. '120-160' or '12'. Omit to start at the first."),
      },
    },
    async ({ fileurl, pages }) => ({ content: await readFileContent(fileurl, pages) })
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
      annotations: READ_ONLY,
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
        `# ${htmlToText(mod.name)}`,
        `Type: ${mod.modname} (instance id ${mod.instance}) · Section: ${htmlToText(section.name)}`,
        mod.url ? `Open in browser: ${mod.url}` : "",
        ...(mod.dates ?? []).map((d) => `${d.label} ${toDate(d.timestamp)}`),
        mod.description ? `\n${htmlToText(mod.description, { links: true })}` : "",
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
          f.type === "url" ? `Link: ${f.filename} -> ${parseGoogleLink(f.fileurl ?? "") ? `moodle_read_google_file(${f.fileurl})` : f.fileurl}` : `File: ${f.filename} -> moodle_read_file(${f.fileurl})`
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
        "description or file names contain the words, and forum posts (announcements and replies " +
        "included) that contain them, with an excerpt. With search_inside_files it also searches the " +
        "text inside PDFs, slides, Word files, code, zip archives and pages, returning the file and page. Ignores " +
        "case and accents. Write the words in the language of the course. Separate alternatives with |, " +
        "such as synonyms or other languages: 'final grade | average | nota final'. In languages written " +
        "without spaces, put one between separate words. Searches this semester's courses unless " +
        "courseids or all_courses is given.",
      annotations: READ_ONLY,
      inputSchema: {
        query: z
          .string()
          .min(1)
          .describe("Words that must all appear; | separates alternatives, e.g. 'exam 2 | second exam'"),
        courseids: z.array(z.number()).optional().describe("Restrict to these course IDs"),
        all_courses: z.boolean().optional().describe("Also search past semesters. Defaults to false."),
        search_inside_files: z
          .boolean()
          .optional()
          .describe(
            "Also search inside the files' text. The first search downloads the files (slower); later " +
              "ones only download new or changed files. Defaults to false."
          ),
      },
    },
    async ({ query, courseids, all_courses, search_inside_files }) => {
      const deadline = Date.now() + SEARCH_TIME_BUDGET_MS;
      const enrolled = await getEnrolledCourses();
      const courses = courseids?.length
        ? enrolled.filter((c) => courseids.includes(c.id))
        : all_courses
          ? enrolled
          : await getCurrentCourses();

      const contents = await Promise.all(
        courses.map(async (c) => ({
          course: { id: c.id, fullname: String(c.fullname ?? c.id) },
          sections: await callMoodleFunction<CourseSection[]>("core_course_get_contents", { courseid: c.id }),
        }))
      );
      const forums = courses.length
        ? await callMoodleFunction<Array<{ id: number; course: number; name: string; cmid: number }>>(
            "mod_forum_get_forums_by_courses",
            { courseids: courses.map((c) => c.id) }
          )
        : [];
      const threads = await Promise.all(
        forums.map(async (f) => {
          const res = await callMoodleFunction<{ discussions: ForumDiscussion[] }>("mod_forum_get_forum_discussions", {
            forumid: f.id,
            sortorder: -1,
            page: 0,
            perpage: FORUM_DISCUSSIONS_SEARCHED,
          });
          return { forum: f, discussions: res.discussions };
        })
      );
      // Replies need one call per discussion: only for discussions that have them, and cached.
      const withReplies = threads.flatMap((t) => t.discussions.filter((d) => (d.numreplies ?? 0) > 0));
      const repliesLeft = await mapWithin(withReplies, 6, deadline, async (d) => {
        try {
          d.posts = await discussionPosts(d);
        } catch {
          // the opening post is still searched
        }
      });

      let materials: MaterialHit[] = [];
      let forumPosts: ForumHit[] = [];
      let insideFiles: FileHit[] = [];
      let filesLeft = 0;
      let unreadable: string[] = [];
      const files = search_inside_files ? contents.flatMap((c) => searchableFiles(c.course, c.sections)) : [];
      // Words first from where they start; if nothing matches, also inside longer words, for languages
      // that join them (German "Abschlussprüfung" for "Prüfung").
      for (const anywhere of [false, true]) {
        materials = contents.flatMap((c) => searchCourseContents(c.course, c.sections, query, anywhere));
        forumPosts = threads.flatMap((t) => searchDiscussions(t.forum, t.discussions, query, anywhere));
        insideFiles = [];
        unreadable = [];
        filesLeft = await mapWithin(files, 4, deadline, async (f) => {
          try {
            const { pages, normalized } = await filePages(f);
            for (const hit of searchPages(pages, query, anywhere, normalized)) {
              insideFiles.push({
                courseid: f.course.id,
                course: f.course.fullname,
                cmid: f.cmid,
                item: f.item,
                filename: f.filename,
                url: f.url,
                ...hit,
              });
            }
          } catch (err) {
            unreadable.push(`${f.filename}: ${err instanceof Error ? err.message : String(err)}`);
          }
        });
        if (materials.length + forumPosts.length + insideFiles.length > 0 || filesLeft || repliesLeft) break;
      }

      const notes = [
        repliesLeft ? `${repliesLeft} forum discussion(s) had their replies skipped (time limit).` : "",
        filesLeft
          ? `${filesLeft} file(s) not searched yet (time limit). Call again with the same query: files ` +
            "already read are cached, so the next call continues where this one stopped."
          : "",
        unreadable.length ? `Could not read: ${unreadable.slice(0, 10).join("; ")}` : "",
      ].filter(Boolean);

      if (materials.length + forumPosts.length + insideFiles.length === 0) {
        const tips = search_inside_files
          ? "Try other words, alternatives with |, or all_courses: true."
          : "Try other words, alternatives with |, or search_inside_files: true.";
        const text = [`Nothing matched "${query}" in ${courses.length} course(s). ${tips}`, ...notes].join("\n");
        return { content: [{ type: "text", text }] };
      }
      const more = (n: number) => (n > MAX_SEARCH_HITS ? `${n - MAX_SEARCH_HITS} more: narrow the query` : undefined);
      const result = {
        materials: materials.slice(0, MAX_SEARCH_HITS),
        moreMaterials: more(materials.length),
        forumPosts: forumPosts.slice(0, MAX_SEARCH_HITS),
        moreForumPosts: more(forumPosts.length),
        insideFiles: search_inside_files
          ? insideFiles.sort((a, b) => Number(!!b.exact) - Number(!!a.exact)).slice(0, MAX_SEARCH_HITS)
          : undefined,
        moreInsideFiles: more(insideFiles.length),
        notes: notes.length ? notes : undefined,
      };
      return json(result);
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
