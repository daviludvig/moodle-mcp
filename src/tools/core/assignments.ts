import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId, getEnrolledCourses } from "../../moodle/client.js";

interface Assignment {
  id: number;
  name: string;
  duedate: number;
}

interface AssignmentsByCourse {
  courses: Array<{ id: number; assignments: Assignment[] }>;
}

interface SubmissionStatus {
  lastattempt?: { submission?: { status?: string } };
}

/**
 * Pure predicate, kept separate from the network calls so it's unit-testable.
 * duedate === 0 means "no due date set" — treated as still pending rather
 * than excluded, since the assignment is genuinely outstanding either way.
 */
export function isPendingSubmission(status: string, duedate: number, now: number): boolean {
  return (status === "new" || status === "draft") && (duedate === 0 || duedate > now);
}

async function resolveCourseIds(courseids?: number[]): Promise<number[]> {
  if (courseids && courseids.length > 0) return courseids;
  const courses = await getEnrolledCourses();
  return courses.map((c) => c.id);
}

export function registerAssignmentTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_assignments",
    {
      title: "Assignments",
      description:
        "Returns the assignments for the given courses, including due dates. " +
        "Without courseids, searches across all enrolled courses.",
      inputSchema: {
        courseids: z
          .array(z.number())
          .optional()
          .describe("List of course IDs. Omit for all enrolled courses."),
      },
    },
    async ({ courseids }) => {
      const ids = await resolveCourseIds(courseids);
      const result = await callMoodleFunction("mod_assign_get_assignments", { courseids: ids });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_pending_submissions",
    {
      title: "Pending assignment submissions",
      description:
        "Returns only the assignments that are NOT yet submitted (status new/draft) and either have " +
        "no due date or a due date still in the future — i.e. what the student actually still needs " +
        "to turn in. Without courseids, checks all enrolled courses.",
      inputSchema: {
        courseids: z
          .array(z.number())
          .optional()
          .describe("List of course IDs. Omit for all enrolled courses."),
      },
    },
    async ({ courseids }) => {
      const ids = await resolveCourseIds(courseids);
      const userid = await getCurrentUserId();
      const now = Math.floor(Date.now() / 1000);

      const result = await callMoodleFunction<AssignmentsByCourse>("mod_assign_get_assignments", {
        courseids: ids,
      });

      const checks = result.courses.flatMap((course) =>
        course.assignments.map(async (assignment) => {
          const status = await callMoodleFunction<SubmissionStatus>("mod_assign_get_submission_status", {
            assignid: assignment.id,
            userid,
          });
          const submissionStatus = status.lastattempt?.submission?.status ?? "new";
          if (!isPendingSubmission(submissionStatus, assignment.duedate, now)) return null;
          return {
            courseid: course.id,
            assignmentid: assignment.id,
            name: assignment.name,
            duedate: assignment.duedate,
            status: submissionStatus,
          };
        })
      );

      const pending = (await Promise.all(checks)).filter((entry) => entry !== null);
      return { content: [{ type: "text", text: JSON.stringify(pending, null, 2) }] };
    }
  );
}
