# Tools

You don't need to know these: ask in your own words and your AI picks the right one.

| Area | Tools |
|---|---|
| **Start here** | `moodle_get_overview`: this semester's courses, pending work, deadlines, recent announcements and unread counts, in one call |
| **Material** | `moodle_search_materials` (item names, forum posts and replies, and the text inside PDFs, slides, Word files, code and zip archives; any language, ignoring accents), `moodle_read_activity` (Page, Book, Label, File, Folder, URL, Assignment), `moodle_read_file` (PDF, PowerPoint, Word and OpenDocument, also from before 2007; notebooks, code, zip archives, text and images), `moodle_read_google_file` (Google Docs, Sheets, Slides and Drive links, also private ones, through your browser), `moodle_download_course_files` |
| **Courses** | `moodle_list_courses`, `moodle_get_course_info` (teachers, syllabus), `moodle_get_course_contents` (the course page as an outline), `moodle_get_module_files`, `moodle_get_course_updates` |
| **Deadlines** | `moodle_get_pending_submissions`, `moodle_get_assignments`, `moodle_get_submission_status` (grade and feedback), `moodle_save_submission_draft` (uploads your file as a draft and never hands it in; if the assignment has no drafts, opens its page for you), `moodle_get_calendar_events`, `moodle_add_to_calendar` (Google Calendar or Outlook), `moodle_get_course_timeline`, `moodle_get_recent_items` |
| **Grades** | `moodle_get_grades`, `moodle_get_course_completion`, `moodle_get_activities_completion`, `moodle_get_badges` |
| **Messages** | `moodle_get_announcements`, `moodle_get_forums`, `moodle_get_forum_discussions`, `moodle_get_forum_posts`, `moodle_get_messages`, `moodle_get_conversation_messages`, `moodle_get_notifications`, `moodle_get_course_groups` |
| **Quizzes** | `moodle_get_quizzes`, `moodle_get_quiz_attempts`, `moodle_get_quiz_attempt_review` |
| **Attendance** | `moodle_get_attendance`; `moodle_mark_attendance` marks your own attendance in an open session, only when you ask (needs the Attendance plugin) |
| **Other activities** | Glossary, Choice, Feedback, Wiki, Lesson, SCORM, Workshop, BigBlueButton |
| **Account** | `moodle_whoami`, `moodle_login`, `moodle_logout` |

Everything is read-only except `moodle_mark_attendance` and `moodle_save_submission_draft`. Tools that take no course look at this semester's courses.

## Ready-made workflows

Apps that support MCP prompts also get ready-made workflows (in Claude Code, type `/`): `mcp__moodle__weekly_plan`, `whats_new`, `course_briefing`, `study_guide`, `flashcards` (a file for Anki), `practice_exam`, `assignment_help` and `grade_check`.
