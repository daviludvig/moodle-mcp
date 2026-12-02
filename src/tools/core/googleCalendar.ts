import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getMoodleUrl } from "../../env.js";
import { getGoogleClient } from "../../google/auth.js";
import { addToGoogleCalendar, type CalendarEntry } from "../../google/calendar.js";
import { callMoodleFunction } from "../../moodle/client.js";

const MAX_DEADLINES = 50; // Moodle's own limit per call

export interface ActionEvent {
  id: number;
  name: string;
  activityname?: string;
  timesort: number;
  url?: string;
  course?: { fullname?: string };
}

/** A Moodle deadline as a 30-minute event that ends when the deadline does. */
export function deadlineEntry(event: ActionEvent, moodleUrl: string): CalendarEntry {
  const due = event.timesort * 1000;
  return {
    key: `${moodleUrl}|event|${event.id}`,
    title: event.activityname || event.name,
    start: new Date(due - 30 * 60 * 1000).toISOString(),
    end: new Date(due).toISOString(),
    description: [event.course?.fullname, event.url].filter(Boolean).join("\n"),
  };
}

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})?)?$/, "Use 2026-12-10 or 2026-12-10T08:20");

export function registerGoogleCalendarTools(server: McpServer): void {
  if (!getGoogleClient()) return; // nothing to offer until this build has an OAuth client

  server.registerTool(
    "moodle_add_to_google_calendar",
    {
      title: "Add deadlines and dates to Google Calendar",
      description:
        "Adds events to a 'Moodle' calendar in the user's Google Calendar; call it only when the user " +
        "asks. Without `events`, adds all their upcoming Moodle deadlines. With `events`, adds those: " +
        "use it for dates found in course documents, such as exams in a syllabus or schedule. The first " +
        "time, the browser opens for the user to log in to Google. Adding a deadline again updates it, " +
        "so calling this again is how to refresh them.",
      inputSchema: {
        events: z
          .array(
            z.object({
              title: z.string().min(1).describe("Include the course, e.g. 'Exam 1 - Computer Networks'"),
              start: date.describe("2026-12-10 for all day, or 2026-12-10T08:20 in the user's local time"),
              end: date.optional().describe("Same format as start. Defaults to one hour, or the same day."),
              description: z.string().optional().describe("E.g. topics, room, and the document the date came from"),
            })
          )
          .min(1)
          .max(MAX_DEADLINES)
          .optional()
          .describe("Omit to add the user's Moodle deadlines"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ events }) => {
      const site = getMoodleUrl();
      let entries: CalendarEntry[];
      if (events) {
        entries = events.map((e) => ({ ...e, key: `${site}|custom|${e.title}|${e.start}` }));
      } else {
        const res = await callMoodleFunction<{ events: ActionEvent[] }>("core_calendar_get_action_events_by_timesort", {
          timesortfrom: Math.floor(Date.now() / 1000),
          limitnum: MAX_DEADLINES,
        });
        entries = res.events.map((e) => deadlineEntry(e, site));
      }
      if (entries.length === 0) return { content: [{ type: "text", text: "There are no upcoming Moodle deadlines to add." }] };

      const { added, updated } = await addToGoogleCalendar(entries);
      const list = (label: string, titles: string[]) => (titles.length ? `${label} (${titles.length}):\n- ${titles.join("\n- ")}` : "");
      const limit = !events && entries.length === MAX_DEADLINES ? `Only the next ${MAX_DEADLINES} deadlines were added.` : "";
      const text = ["Saved in the 'Moodle' calendar of Google Calendar.", list("Added", added), list("Updated", updated), limit];
      return { content: [{ type: "text", text: text.filter(Boolean).join("\n") }] };
    }
  );
}
