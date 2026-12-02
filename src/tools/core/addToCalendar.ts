import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { openInBrowser } from "../../auth/sso.js";
import { getMoodleUrl } from "../../env.js";
import { callMoodleFunction } from "../../moodle/client.js";

// The user adds everything on the calendar's own page, so there is no app to register with Google or
// Microsoft, no permission to grant and no login to store.
const CALENDARS = {
  google: { name: "Google Calendar", url: "https://calendar.google.com/calendar" },
  outlook: { name: "Outlook", url: "https://outlook.live.com/calendar/0" },
  outlook_work: { name: "Outlook", url: "https://outlook.office.com/calendar/0" },
};
export type CalendarApp = keyof typeof CALENDARS;
const HOUR_MS = 60 * 60 * 1000;

const query = (params: Record<string, string>) => new URLSearchParams(params).toString().replace(/\+/g, "%20");

/** The app's "add this calendar?" page for the user's Moodle calendar, which the app then keeps updated. */
export function subscribeLink(app: CalendarApp, moodleUrl: string, userid: number, authtoken: string): string {
  // "custom" is Moodle's widest export range; the others stop after about two months.
  const feed = `${moodleUrl}/calendar/export_execute.php?${query({
    userid: String(userid),
    authtoken,
    preset_what: "all",
    preset_time: "custom",
  })}`;
  const { url } = CALENDARS[app];
  return app === "google"
    ? `${url}/render?${query({ cid: feed.replace(/^https?:/, "webcal:") })}`
    : `${url}/addfromweb?${query({ url: feed, name: "Moodle" })}`;
}

export interface NewEvent {
  title: string;
  /** "2026-12-10" (all day) or "2026-12-10T08:20"; without an offset it's this computer's time zone. */
  start: string;
  end?: string;
  description?: string;
}

/** The app's "new event" page, filled in. All-day ends are inclusive here and exclusive in the links. */
export function eventLink(app: CalendarApp, { title, start, end, description }: NewEvent): string {
  const allDay = !start.includes("T");
  if (end && end.includes("T") === allDay) throw new Error(`"${title}": start and end must both be dates, or both have a time.`);
  const from = new Date(start).getTime();
  const to = end ? new Date(end).getTime() : from + (allDay ? 0 : HOUR_MS);
  if (Number.isNaN(from) || Number.isNaN(to)) throw new Error(`"${title}": invalid date.`);
  if (to < from) throw new Error(`"${title}" ends before it starts.`);
  const format = (ms: number) => new Date(ms).toISOString().replace(/\.\d+/, "").slice(0, allDay ? 10 : undefined);
  const dates = [format(from), format(allDay ? to + 24 * HOUR_MS : to)];
  const { url } = CALENDARS[app];
  if (app === "google") {
    return `${url}/r/eventedit?${query({
      action: "TEMPLATE",
      text: title,
      dates: dates.join("/").replace(/[-:]/g, ""),
      ...(description ? { details: description } : {}),
    })}`;
  }
  return `${url}/deeplink/compose?${query({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: title,
    startdt: dates[0],
    enddt: dates[1],
    ...(allDay ? { allday: "true" } : {}),
    ...(description ? { body: description } : {}),
  })}`;
}

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})?)?$/, "Use 2026-12-10 or 2026-12-10T08:20");

export function registerAddToCalendarTools(server: McpServer): void {
  server.registerTool(
    "moodle_add_to_calendar",
    {
      title: "Add deadlines and dates to Google Calendar or Outlook",
      description:
        "Opens the user's calendar in their browser, ready for them to confirm; call it only when they " +
        "ask. Without `events`, it offers their whole Moodle calendar (all deadlines): they confirm once " +
        "and the calendar keeps it updated. With `events`, it opens one filled-in event per tab for them to " +
        "save: use it for dates found in course documents, such as exams in a syllabus or schedule. " +
        "Nothing is added until the user confirms, so don't say it was.",
      inputSchema: {
        app: z
          .enum(["google", "outlook", "outlook_work"])
          .optional()
          .describe("outlook: a personal Outlook.com account; outlook_work: a university or work one. Defaults to google."),
        events: z
          .array(
            z.object({
              title: z.string().min(1).max(200).describe("Include the course, e.g. 'Exam 1 - Computer Networks'"),
              start: date.describe("2026-12-10 for all day, or 2026-12-10T08:20 in the user's local time"),
              end: date.optional().describe("Same format as start. Defaults to one hour, or the same day."),
              // Windows limits the command that opens the browser to 8191 characters.
              description: z.string().max(1000).optional().describe("E.g. topics, room, and the document the date came from"),
            })
          )
          .min(1)
          .max(10)
          .optional()
          .describe("Omit to add the user's whole Moodle calendar"),
      },
    },
    async ({ app = "google", events }) => {
      const { name } = CALENDARS[app];
      if (events) {
        const links = events.map((e) => eventLink(app, e));
        links.forEach(openInBrowser);
        const list = events.map((e, i) => `- ${e.title}: ${links[i]}`).join("\n");
        const text = `Opened ${events.length} event(s) in ${name}, one per tab. The user must click Save in each.\n${list}`;
        return { content: [{ type: "text", text }] };
      }
      const { userid } = await callMoodleFunction<{ userid: number }>("core_webservice_get_site_info");
      const { token } = await callMoodleFunction<{ token: string }>("core_calendar_get_calendar_export_token");
      // The link isn't returned: anyone who has it can read the user's Moodle calendar.
      openInBrowser(subscribeLink(app, getMoodleUrl(), userid, token));
      const text =
        `Opened ${name} asking whether to add the Moodle calendar. The user must confirm there. ${name} then ` +
        "updates it by itself (changes can take a day or more). It's a private link to their Moodle calendar: " +
        `only ${name} gets it, and they shouldn't share it.`;
      return { content: [{ type: "text", text }] };
    }
  );
}
