import { createHash } from "node:crypto";
import { googleAccessToken, loadGoogleLogin, resetGoogleSession, updateGoogleLogin } from "./auth.js";

const API = "https://www.googleapis.com/calendar/v3";
const FETCH_TIMEOUT_MS = 20_000;
const HOUR_MS = 60 * 60 * 1000;

export interface CalendarEntry {
  /** Identifies the event across calls, so adding it again updates it instead of duplicating it. */
  key: string;
  title: string;
  /** "2026-12-10" (all day), or a date and time; without an offset it's this computer's time zone. */
  start: string;
  end?: string;
  description?: string;
}

const isAllDay = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date);

function parseDate(value: string): Date {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid date: ${value}`);
  return date;
}

/** The Google Calendar event for an entry. All-day ends are inclusive here and exclusive at Google. */
export function toGoogleEvent({ key, title, start, end, description }: CalendarEntry) {
  if (end && isAllDay(start) !== isAllDay(end)) {
    throw new Error(`"${title}": start and end must both be dates, or both have a time.`);
  }
  const from = parseDate(start);
  const to = end ? parseDate(end) : new Date(from.getTime() + (isAllDay(start) ? 0 : HOUR_MS));
  if (to < from) throw new Error(`"${title}" ends before it starts.`);
  const day = (d: Date) => d.toISOString().slice(0, 10);
  return {
    id: createHash("sha1").update(key).digest("hex"), // hex is within the characters Google allows in ids
    status: "confirmed", // brings the event back if the user had deleted it
    summary: title,
    description,
    ...(isAllDay(start)
      ? { start: { date: day(from) }, end: { date: day(new Date(to.getTime() + 24 * HOUR_MS)) } }
      : { start: { dateTime: from.toISOString() }, end: { dateTime: to.toISOString() } }),
  };
}

async function callGoogle(method: string, path: string, body?: unknown): Promise<{ status: number; data: { id?: string } }> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await googleAccessToken()}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const data = (await res.json()) as { id?: string; error?: { message?: string } };
  if (res.status === 401) resetGoogleSession(); // access revoked meanwhile: the next call logs in again
  if (!res.ok && ![404, 409, 410].includes(res.status)) {
    throw new Error(`Google Calendar: ${data.error?.message ?? `HTTP ${res.status}`}`);
  }
  return { status: res.status, data };
}

/** The "Moodle" calendar this app made, created on first use or if the user deleted it. */
async function moodleCalendarId(): Promise<string> {
  await googleAccessToken(); // a new login may be needed before the saved calendar can be checked
  const { calendarId } = loadGoogleLogin();
  if (calendarId && (await callGoogle("GET", `/calendars/${encodeURIComponent(calendarId)}`)).status === 200) {
    return calendarId;
  }
  const { data } = await callGoogle("POST", "/calendars", { summary: "Moodle" });
  if (!data.id) throw new Error("Google Calendar did not create the Moodle calendar.");
  updateGoogleLogin({ calendarId: data.id });
  return data.id;
}

/** Adds the entries to the user's "Moodle" Google calendar, updating the ones already there. */
export async function addToGoogleCalendar(entries: CalendarEntry[]): Promise<{ added: string[]; updated: string[] }> {
  const events = entries.map(toGoogleEvent); // reject bad dates before writing anything
  const path = `/calendars/${encodeURIComponent(await moodleCalendarId())}/events`;
  const result = { added: [] as string[], updated: [] as string[] };
  for (const event of events) {
    const { status } = await callGoogle("POST", path, event);
    if (status === 200) {
      result.added.push(event.summary);
      continue;
    }
    // 409: the id exists. PATCH keeps what the user changed in it, like colors and reminders.
    const patched = status === 409 ? await callGoogle("PATCH", `${path}/${event.id}`, event) : { status };
    if (patched.status !== 200) throw new Error(`Google Calendar refused "${event.summary}" (HTTP ${patched.status}).`);
    result.updated.push(event.summary);
  }
  return result;
}
