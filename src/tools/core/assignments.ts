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

export interface PendingSubmission {
  courseid: number;
  assignmentid: number;
  name: string;
  duedate: number;
  status: string;
}

async function resolveCourseIds(courseids?: number[]): Promise<number[]> {
  if (courseids && courseids.length > 0) return courseids;
  const courses = await getEnrolledCourses();
  return courses.map((c) => c.id);
}

/** Assignments not submitted yet whose due date (if any) is still ahead. */
export async function getPendingSubmissions(ids: number[]): Promise<PendingSubmission[]> {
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
  return (await Promise.all(checks)).filter((entry) => entry !== null);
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
      const pending = await getPendingSubmissions(await resolveCourseIds(courseids));
      return { content: [{ type: "text", text: JSON.stringify(pending, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_submission_status",
    {
      title: "Submission status, grade and feedback",
      description:
        "For one assignment: whether you submitted, the submitted files/text, grading status, " +
        "the grade and the teacher's feedback comments. Get assignment ids from moodle_get_assignments.",
      inputSchema: {
        assignid: z.number().describe("Assignment id (not the cmid)"),
      },
    },
    async ({ assignid }) => {
      const status = await callMoodleFunction("mod_assign_get_submission_status", { assignid });
      return { content: [{ type: "text", text: JSON.stringify(status, null, 2) }] };
    }
  );
}
