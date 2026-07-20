import { config } from "dotenv";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { projectRoot } from "./env.js";
import { registerAuthTools } from "./tools/core/auth.js";
import { registerCourseTools } from "./tools/core/courses.js";
import { registerGradeTools } from "./tools/core/grades.js";
import { registerAssignmentTools } from "./tools/core/assignments.js";
import { registerCalendarTools } from "./tools/core/calendar.js";
import { registerCompletionTools } from "./tools/core/completion.js";
import { registerMessageTools } from "./tools/core/messages.js";
import { registerNotificationTools } from "./tools/core/notifications.js";
import { registerBadgeTools } from "./tools/core/badges.js";
import { registerGroupTools } from "./tools/core/groups.js";
import { registerDashboardTools } from "./tools/core/dashboard.js";
import { registerForumTools } from "./tools/activities/forums.js";
import { registerQuizTools } from "./tools/activities/quizzes.js";
import { registerGlossaryTools } from "./tools/activities/glossary.js";
import { registerChoiceTools } from "./tools/activities/choice.js";
import { registerFeedbackTools } from "./tools/activities/feedback.js";
import { registerWikiTools } from "./tools/activities/wiki.js";
import { registerLessonTools } from "./tools/activities/lesson.js";
import { registerScormTools } from "./tools/activities/scorm.js";
import { registerWorkshopTools } from "./tools/activities/workshop.js";
import { registerBigBlueButtonTools } from "./tools/activities/bigbluebutton.js";

config({ path: path.join(projectRoot, ".env") });

const server = new McpServer({
  name: "moodle-mcp",
  version: "0.1.0",
});

registerAuthTools(server);
registerCourseTools(server);
registerGradeTools(server);
registerAssignmentTools(server);
registerCalendarTools(server);
registerCompletionTools(server);
registerMessageTools(server);
registerNotificationTools(server);
registerBadgeTools(server);
registerGroupTools(server);
registerDashboardTools(server);
registerForumTools(server);
registerQuizTools(server);
registerGlossaryTools(server);
registerChoiceTools(server);
registerFeedbackTools(server);
registerWikiTools(server);
registerLessonTools(server);
registerScormTools(server);
registerWorkshopTools(server);
registerBigBlueButtonTools(server);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal error in moodle-mcp:", err);
  process.exit(1);
});
