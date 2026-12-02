import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

// Guided workflows. Each prompt tells the model which tools to chain for a
// common student request, so it gathers the right context before answering.
// Clients show them as slash commands (e.g. /mcp__moodle__weekly_plan in Claude Code).

const REPLY_RULE = "Reply in the language the user writes in. Dates in the user's local time.";

function prompt(text: string) {
  return { messages: [{ role: "user" as const, content: { type: "text" as const, text: `${text}\n\n${REPLY_RULE}` } }] };
}

export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "weekly_plan",
    {
      title: "Plan my week",
      description: "Everything due soon across your courses, prioritized into a day-by-day plan.",
      argsSchema: { days: z.string().optional().describe("How many days ahead (default 7)") },
    },
    ({ days }) =>
      prompt(
        `Build my study plan for the next ${days || "7"} days.
1. Call moodle_get_overview with days=${days || "7"}.
2. For each pending submission and upcoming deadline, call moodle_read_activity (courseid + cmid; find the cmid with moodle_search_materials if needed) to read the statement and estimate the effort.
3. Check recentAnnouncements for exam dates or changed deadlines that are not in the calendar.
4. Output: a table sorted by deadline (what, course, due, effort, status), then a day-by-day plan that leaves a buffer before each deadline. Flag anything due in under 48 hours.`
      )
  );

  server.registerPrompt(
    "whats_new",
    {
      title: "What's new on Moodle",
      description: "Briefing of announcements, new material, grades and messages since a few days ago.",
      argsSchema: { days: z.string().optional().describe("Look back this many days (default 7)") },
    },
    ({ days }) =>
      prompt(
        `Give me a briefing of what changed on Moodle in the last ${days || "7"} days.
1. Call moodle_get_announcements with days=${days || "7"} and moodle_get_course_updates with days=${days || "7"}.
2. Call moodle_get_notifications (limit 20). If moodle_get_overview reports unread conversations, call moodle_get_messages and read the unread ones with moodle_get_conversation_messages.
3. Output, grouped by course: announcements (one line each, keep dates and numbers exact), new or changed material, grades released, messages. Put anything that needs action first.`
      )
  );

  server.registerPrompt(
    "course_briefing",
    {
      title: "Catch me up on a course",
      description: "Teachers, syllabus, how grading works, what was covered and what's next in one course.",
      argsSchema: { course: z.string().describe("Course name or part of it") },
    },
    ({ course }) =>
      prompt(
        `Catch me up on the course "${course}".
1. Find it with moodle_list_courses (match by name, prefer the current semester) and call moodle_get_course_info.
2. Call moodle_get_course_contents. From the item names and sections, pick the documents that describe how the course works (syllabus, schedule, first-class slides, whatever they are called in the course's language) and read them with moodle_read_activity or moodle_read_file.
3. Call moodle_get_announcements for that course and moodle_get_grades with its courseid.
4. Output: teachers, how the final grade is computed, the schedule (covered so far vs. coming next), upcoming assessments, my grades so far, and the 3 most important things to do now.`
      )
  );

  server.registerPrompt(
    "study_guide",
    {
      title: "Study guide for a topic",
      description: "Reads the course material on a topic and turns it into a summary, key concepts and practice questions.",
      argsSchema: {
        course: z.string().describe("Course name or part of it"),
        topic: z.string().describe("Topic, chapter or exam to study for"),
      },
    },
    ({ course, topic }) =>
      prompt(
        `Make me a study guide on "${topic}" for the course "${course}".
1. Find the course id with moodle_list_courses.
2. Call moodle_search_materials with words from the topic in that course. If nothing matches, look through moodle_get_course_contents for the sections that cover it.
3. Read the relevant items with moodle_read_activity or moodle_read_file (slides, PDFs, pages). Use only what the material says, and cite the file and page.
4. Check moodle_get_quizzes and moodle_get_quiz_attempt_review for past attempts on this topic and focus on what I got wrong.
5. Output: a structured summary, key definitions and formulas, common pitfalls, and 10 practice questions with answers hidden at the end.`
      )
  );

  server.registerPrompt(
    "flashcards",
    {
      title: "Flashcards for Anki",
      description: "Question and answer cards made from the course's own material, as a file Anki imports.",
      argsSchema: {
        course: z.string().describe("Course name"),
        topic: z.string().describe("Topic, chapter or exam"),
        cards: z.string().optional().describe("How many cards. Defaults to 20."),
      },
    },
    ({ course, topic, cards }) =>
      prompt(
        `Make ${cards || "20"} flashcards on "${topic}" from the course "${course}".
1. Find the course with moodle_list_courses (prefer the current semester) and call moodle_get_course_contents to see which items cover the topic. If the names don't show it, call moodle_search_materials with search_inside_files.
2. Read that material with moodle_read_activity or moodle_read_file. Write cards only from what it says. If it covers less than I asked for, make fewer cards and tell me.
3. One idea per card: a question that can be answered from memory, and a short answer. Prefer definitions, differences, steps and "why" over trivia. Don't repeat cards.
4. Give them as tab-separated text that Anki imports (File > Import), with no tabs or line breaks inside a field:
#separator:tab
#columns:Front	Back	Source
question	answer	file name, page or slide
If you can create files, save it as a .txt file and tell me where; otherwise put it in one code block.`
      )
  );

  server.registerPrompt(
    "practice_exam",
    {
      title: "Practice exam",
      description: "Questions like the real exam's, from the material it covers, with the answers at the end.",
      argsSchema: {
        course: z.string().describe("Course name"),
        exam: z.string().optional().describe("Which exam, e.g. 'second exam'. Defaults to the next one."),
      },
    },
    ({ course, exam }) =>
      prompt(
        `Give me a practice exam for ${exam ? `"${exam}"` : "the next exam"} of the course "${course}".
1. Find the course with moodle_list_courses (prefer the current semester). Find out what the exam covers and its format: the exam's own item and the course documents (moodle_get_course_contents, then moodle_read_activity) and moodle_get_announcements. Tell me what you found and where; if the topics aren't stated anywhere, say what you assumed.
2. Read the material for those topics with moodle_read_activity or moodle_read_file.
3. See how this teacher asks: past exams or exercise lists in the course, and my own reviews (moodle_get_quizzes, moodle_get_quiz_attempts, then moodle_get_quiz_attempt_review).
4. Write 8 to 12 new questions with points, in the same style and covering all the topics. Don't copy past questions, and don't show any answer yet.
5. After the questions, offer two options: I answer and you correct me, or you show the answers. Each answer cites the file and page it comes from.`
      )
  );

  server.registerPrompt(
    "assignment_help",
    {
      title: "Help me with an assignment",
      description: "Reads an assignment's statement, attachments and rubric, then plans the work. It never submits for you.",
      argsSchema: {
        course: z.string().describe("Course name or part of it"),
        assignment: z.string().describe("Assignment name or part of it"),
      },
    },
    ({ course, assignment }) =>
      prompt(
        `Help me get started on the assignment "${assignment}" in the course "${course}".
1. Find it with moodle_search_materials (query: words from the assignment name).
2. Call moodle_read_activity with its courseid and cmid to get the statement, due date, my submission status and any feedback. Read every attached file with moodle_read_file.
3. Look for related material (slides, examples) with moodle_search_materials and read what's relevant.
4. Output: what is being asked, the deliverables and format, how it's graded, the deadline and time left, a step-by-step plan, and questions to ask the teacher if something is ambiguous. Help me understand and plan. Don't write the graded work for me unless I ask.`
      )
  );

  server.registerPrompt(
    "grade_check",
    {
      title: "Where do my grades stand",
      description: "Current grades per course, what's still open, and what you need to pass.",
      argsSchema: { course: z.string().optional().describe("One course, or leave empty for all") },
    },
    ({ course }) =>
      prompt(
        `Show me where my grades stand${course ? ` in "${course}"` : " in this semester's courses"}.
1. Call moodle_get_grades without a courseid for the overview, then with each relevant courseid for the item breakdown.
2. To learn how the final grade is computed, call moodle_get_course_contents, pick by name the documents likely to describe the grading (a syllabus or course plan, in any language) and read them. If that fails, moodle_search_materials with search_inside_files and words for "average", "weight", "final grade" in the course's language. If it can't be found, say the weighting is assumed.
3. Call moodle_get_pending_submissions to list assessed work that is still open.
4. Output per course: current grade, graded items, missing items, and the minimum score I need on what's left to pass (use the pass mark from the syllabus, or say which one you assumed).`
      )
  );
}
