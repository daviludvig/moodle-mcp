// `npm run e2e:demo`: calls every tool of the real MCP server on Moodle's public demo school, as the
// demo student whose login is printed on the site's login page. It has every kind of activity and
// runs the newest Moodle. Not in CI: the site is shared, and it is reset every hour.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "moodle-demo-"));
const client = new Client({ name: "demo-tools", version: "1" });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [path.join(ROOT, "dist", "index.js")],
    env: {
      ...process.env,
      MOODLE_URL: "https://school.moodledemo.net",
      MOODLE_USERNAME: "student",
      MOODLE_PASSWORD: process.env.MOODLE_DEMO_PASSWORD ?? "moodle26", // changes with the year
      // An empty store and no token from .env: this machine's real Moodle token must not go to the demo.
      MOODLE_TOKEN: "",
      MOODLE_MCP_TOKEN_STORE: path.join(tmp, "token"),
      BROWSER: `"${process.execPath}" --version`, // open nothing
    },
  })
);

// Not called: they log in or out, or write.
const SKIPPED = new Set(["moodle_login", "moodle_logout", "moodle_mark_attendance", "moodle_save_submission_draft", "moodle_read_google_file"]);
// What the demo refuses, with the reason. Anything else that fails is a bug.
const EXPECTED = [
  [/nopermission|nopermissiontoview|notingroup/i, "the teacher doesn't show this to students"],
  [/usernotcompletedcourse|completionnotenabled|nocriteriaset/i, "the course doesn't track this"],
];

const MAX_LIST_CHARS = 50_000;

const results = [];
async function call(name, args = {}) {
  const started = Date.now();
  const res = await client.callTool({ name, arguments: args }, undefined, { timeout: 180_000 });
  const text = res.content.map((c) => c.text ?? `[${c.type}]`).join("\n");
  const expected = res.isError && EXPECTED.find(([pattern]) => pattern.test(text))?.[1];
  // Lists must fit in an AI app's limits; reading a file or a page may be long.
  const tooBig = !res.isError && !/read_|contents|review|posts|search/.test(name) && text.length > MAX_LIST_CHARS;
  const outcome = tooBig ? "TOO BIG" : !res.isError ? "ok" : expected ? "refused" : "FAILED";
  results.push({ name, outcome });
  const detail = outcome === "ok" ? `${text.length} chars` : outcome === "refused" ? expected : text.slice(0, 250);
  console.log(`${outcome.padEnd(8)} ${name} ${JSON.stringify(args)} (${((Date.now() - started) / 1000).toFixed(1)} s): ${detail}`);
  try {
    return res.isError ? undefined : JSON.parse(text);
  } catch {
    return text;
  }
}
/** Calls a tool for the first few items until one works (some are closed to students). */
async function callFirst(name, items, args) {
  for (const item of (items ?? []).slice(0, 6)) {
    const result = await call(name, args(item));
    if (result !== undefined) return result;
  }
  if (!items?.length) {
    results.push({ name, outcome: "FAILED" });
    console.log(`FAILED   ${name}: nothing to call it with`);
  }
  return undefined;
}

try {
  // Overview, courses and material
  await call("moodle_whoami");
  await call("moodle_get_overview");
  const courses = await call("moodle_list_courses");
  const courseids = courses.map((c) => c.id);
  const course = courses.find((c) => /Activity Examples/i.test(c.fullname)) ?? courses[0];
  await call("moodle_get_course_info", { courseid: course.id });
  await call("moodle_get_course_contents", { courseid: course.id });
  await call("moodle_get_module_files", { courseid: course.id });
  await call("moodle_get_course_updates", { courseids: [course.id] });
  await call("moodle_search_materials", { query: "climb | film", courseids, search_inside_files: true });
  await call("moodle_download_course_files", { courseid: course.id, folder: path.join(tmp, "files") });

  // One readable item of each kind, Book included
  const seen = new Set();
  for (const id of courseids) {
    const outline = await client.callTool({ name: "moodle_get_course_contents", arguments: { courseid: id } });
    for (const [, kind, cmid] of outline.content[0].text.matchAll(/\[(book|page|label|resource|folder|url|assign), cmid (\d+)\]/g)) {
      if (seen.has(kind)) continue;
      seen.add(kind);
      const text = String(await call("moodle_read_activity", { courseid: id, cmid: Number(cmid) }));
      if (kind === "book" && text.length < 500) results.push({ name: "book text", outcome: "FAILED" });
    }
  }
  const files = await call("moodle_search_materials", { query: "pdf", courseids });
  const file = files.materials?.flatMap((m) => m.files).find((f) => /\.pdf$/i.test(f.filename ?? ""));
  if (file) await call("moodle_read_file", { fileurl: file.url });

  // Work, grades and messages
  await call("moodle_get_pending_submissions");
  const assignments = await call("moodle_get_assignments", { courseids });
  await callFirst("moodle_get_submission_status", assignments.courses.flatMap((c) => c.assignments), (a) => ({ assignid: a.id }));
  await call("moodle_get_calendar_events");
  await call("moodle_add_to_calendar");
  await call("moodle_get_course_timeline", { classification: "past" });
  await call("moodle_get_recent_items");
  await call("moodle_get_grades");
  await call("moodle_get_grades", { courseid: course.id });
  await callFirst("moodle_get_course_completion", courses, (c) => ({ courseid: c.id }));
  await call("moodle_get_activities_completion", { courseid: course.id });
  await call("moodle_get_badges");
  await call("moodle_get_announcements", { days: 3650 });
  const forums = await call("moodle_get_forums", { courseids });
  const threads = await callFirst("moodle_get_forum_discussions", forums, (f) => ({ forumid: f.id }));
  await callFirst("moodle_get_forum_posts", threads?.discussions ?? threads, (d) => ({ discussionid: d.discussion }));
  const messages = await call("moodle_get_messages");
  const conversation = (messages?.conversations ?? messages ?? [])[0];
  if (conversation) await call("moodle_get_conversation_messages", { conversationid: conversation.id });
  await call("moodle_get_notifications");
  await call("moodle_get_course_groups", { courseid: course.id });
  await call("moodle_get_attendance", { courseids: [course.id] });

  // Every activity kind: the list, then one instance
  const quizzes = await call("moodle_get_quizzes", { courseids });
  let attempt;
  for (const q of quizzes.quizzes.slice(0, 15)) {
    const attempts = await call("moodle_get_quiz_attempts", { quizid: q.id });
    attempt = attempts?.attempts?.find((a) => a.state === "finished");
    if (attempt) break;
  }
  if (attempt) await call("moodle_get_quiz_attempt_review", { attemptid: attempt.id });
  const glossaries = (await call("moodle_get_glossaries", { courseids })).glossaries;
  await callFirst("moodle_search_glossary", glossaries, (g) => ({ glossaryid: g.id, query: "a" }));
  await callFirst("moodle_get_choice_results", (await call("moodle_get_choices", { courseids })).choices, (c) => ({ choiceid: c.id }));
  await callFirst("moodle_get_feedback_analysis", (await call("moodle_get_feedbacks", { courseids })).feedbacks, (f) => ({ feedbackid: f.id }));
  const pages = await callFirst("moodle_get_wiki_pages", (await call("moodle_get_wikis", { courseids })).wikis, (w) => ({ wikiid: w.id }));
  await callFirst("moodle_get_wiki_page_content", pages?.pages, (p) => ({ pageid: p.id }));
  await callFirst("moodle_get_lesson_grade", (await call("moodle_get_lessons", { courseids })).lessons, (l) => ({ lessonid: l.id }));
  await callFirst("moodle_get_scorm_progress", (await call("moodle_get_scorm_packages", { courseids })).scorms, (s) => ({ scormid: s.id }));
  await callFirst("moodle_get_workshop_status", (await call("moodle_get_workshops", { courseids })).workshops, (w) => ({ workshopid: w.id }));
  await callFirst("moodle_get_bbb_recordings", (await call("moodle_get_bbb_sessions", { courseids })).bigbluebuttonbns, (b) => ({ bbbid: b.id }));

  const called = new Set(results.map((r) => r.name));
  const missed = (await client.listTools()).tools.map((t) => t.name).filter((n) => !called.has(n) && !SKIPPED.has(n));
  const failed = [...new Set(results.filter((r) => r.outcome === "FAILED" || r.outcome === "TOO BIG").map((r) => r.name))];
  const onlyRefused = [...called].filter((n) => results.filter((r) => r.name === n).every((r) => r.outcome === "refused"));
  console.log(`\n${called.size} tools called. Failed: ${failed.join(", ") || "none"}.`);
  console.log(`Never answered, only refused: ${onlyRefused.join(", ") || "none"}. Not called: ${missed.join(", ") || "none"}.`);
  process.exitCode = failed.length ? 1 : 0;
} finally {
  await client.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
