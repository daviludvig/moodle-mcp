import { config } from "dotenv";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { projectRoot } from "./env.js";
import { registerAuthTools } from "./tools/auth.js";
import { registerCourseTools } from "./tools/courses.js";
import { registerGradeTools } from "./tools/grades.js";
import { registerAssignmentTools } from "./tools/assignments.js";
import { registerCalendarTools } from "./tools/calendar.js";
import { registerCompletionTools } from "./tools/completion.js";
import { registerForumTools } from "./tools/forums.js";
import { registerQuizTools } from "./tools/quizzes.js";
import { registerMessageTools } from "./tools/messages.js";
import { registerNotificationTools } from "./tools/notifications.js";
import { registerBadgeTools } from "./tools/badges.js";
import { registerGroupTools } from "./tools/groups.js";
import { registerDashboardTools } from "./tools/dashboard.js";
import { registerGlossaryTools } from "./tools/glossary.js";
import { registerChoiceTools } from "./tools/choice.js";
import { registerFeedbackTools } from "./tools/feedback.js";
import { registerWikiTools } from "./tools/wiki.js";
import { registerLessonTools } from "./tools/lesson.js";
import { registerScormTools } from "./tools/scorm.js";
import { registerWorkshopTools } from "./tools/workshop.js";
import { registerBigBlueButtonTools } from "./tools/bigbluebutton.js";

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
registerForumTools(server);
registerQuizTools(server);
registerMessageTools(server);
registerNotificationTools(server);
registerBadgeTools(server);
registerGroupTools(server);
registerDashboardTools(server);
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
