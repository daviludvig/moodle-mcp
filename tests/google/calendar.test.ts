import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The token store in memory (tests/auth/secretStore.test.ts covers the real one), and a "browser"
// that approves the login the way Google does: by going back to the app's 127.0.0.1 address.
const store = vi.hoisted(() => ({ saved: null as string | null }));
const browser = vi.hoisted(() => ({ open: (_url: string): void => {} }));
vi.mock("../../src/auth/secretStore.js", () => ({
  getGoogleStorePath: () => "google",
  loadToken: () => store.saved,
  saveToken: (value: string) => {
    store.saved = value;
  },
}));
vi.mock("../../src/auth/sso.js", () => ({ openInBrowser: (url: string) => browser.open(url) }));

import { resetGoogleSession } from "../../src/google/auth.js";
import { addToGoogleCalendar, toGoogleEvent } from "../../src/google/calendar.js";
import { deadlineEntry } from "../../src/tools/core/googleCalendar.js";

const SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
const realFetch = globalThis.fetch;

/** Just enough of Google's OAuth and Calendar APIs to check what we send them. */
function fakeGoogle() {
  const google = {
    logins: 0,
    refreshTokenValid: true,
    grantedScope: SCOPE,
    challenge: "",
    calendars: new Map<string, Map<string, Record<string, unknown>>>(),
  };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

  browser.open = (url) => {
    const q = new URL(url).searchParams;
    google.logins++;
    google.challenge = q.get("code_challenge") ?? "";
    const back = q.get("redirect_uri") as string;
    void (async () => {
      expect((await realFetch(`${back}/?code=forged&state=wrong`)).status).toBe(404); // must be ignored
      await realFetch(`${back}/?code=good-code&state=${q.get("state")}`);
    })();
  };

  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url === "https://oauth2.googleapis.com/token") {
      const p = init.body as URLSearchParams;
      if (p.get("grant_type") === "refresh_token") {
        return google.refreshTokenValid ? json(200, { access_token: "at", expires_in: 3600 }) : json(400, { error: "invalid_grant" });
      }
      const challenge = createHash("sha256").update(p.get("code_verifier") ?? "").digest("base64url");
      if (p.get("code") !== "good-code" || challenge !== google.challenge) return json(400, { error: "invalid_grant" });
      google.refreshTokenValid = true;
      return json(200, { access_token: "at", refresh_token: "rt", expires_in: 3600, scope: google.grantedScope });
    }
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer at");
    const [, calendarId, , eventId] = new URL(url).pathname.replace("/calendar/v3/", "").split("/");
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    if (!calendarId) {
      const id = `cal${google.calendars.size + 1}`;
      google.calendars.set(id, new Map());
      return json(200, { id });
    }
    const events = google.calendars.get(calendarId);
    if (!events) return json(404, { error: { message: "Not Found" } });
    if (init.method === "GET") return json(200, { id: calendarId });
    if (init.method === "PATCH") {
      events.set(eventId, { ...events.get(eventId), ...body });
      return json(200, { id: eventId });
    }
    if (events.has(body.id)) return json(409, { error: { message: "already exists" } });
    events.set(body.id, body);
    return json(200, { id: body.id });
  });
  return google;
}

beforeEach(() => {
  store.saved = null;
  resetGoogleSession();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("GOOGLE_CLIENT_ID", "client");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("addToGoogleCalendar", () => {
  const exam = { key: "k1", title: "Exam 1", start: "2026-12-10T08:20:00Z" };

  it("logs in through the browser once, then reuses the saved login and calendar", async () => {
    const google = fakeGoogle();
    expect(await addToGoogleCalendar([exam])).toEqual({ added: ["Exam 1"], updated: [] });
    resetGoogleSession(); // as after restarting the server
    expect(await addToGoogleCalendar([{ ...exam, key: "k2", title: "Exam 2" }])).toEqual({ added: ["Exam 2"], updated: [] });
    expect(google.logins).toBe(1);
    expect([...google.calendars.values()].map((c) => c.size)).toEqual([2]);
  });

  it("updates an event that is already there, keeping what the user changed in it", async () => {
    const google = fakeGoogle();
    await addToGoogleCalendar([exam]);
    const events = google.calendars.get("cal1")!;
    const [id] = events.keys();
    events.set(id, { ...events.get(id), colorId: "5" });
    expect(await addToGoogleCalendar([{ ...exam, start: "2026-12-11T08:20:00Z" }])).toEqual({ added: [], updated: ["Exam 1"] });
    expect(events.size).toBe(1);
    expect(events.get(id)).toMatchObject({ colorId: "5", start: { dateTime: "2026-12-11T08:20:00.000Z" } });
  });

  it("logs in again after the access was revoked, and makes a new calendar if it was deleted", async () => {
    const google = fakeGoogle();
    await addToGoogleCalendar([exam]);
    google.refreshTokenValid = false;
    google.calendars.set("cal1-deleted", google.calendars.get("cal1")!);
    google.calendars.delete("cal1");
    resetGoogleSession();
    expect((await addToGoogleCalendar([exam])).added).toEqual(["Exam 1"]);
    expect(google.logins).toBe(2);
  });

  it("saves nothing when the calendar permission is not granted", async () => {
    const google = fakeGoogle();
    google.grantedScope = "openid";
    await expect(addToGoogleCalendar([exam])).rejects.toThrow("permission was not granted");
    expect(store.saved).toBeNull();
  });

  it("rejects a bad date before writing anything", async () => {
    const google = fakeGoogle();
    await expect(addToGoogleCalendar([exam, { key: "k", title: "Bad", start: "2026-99-99" }])).rejects.toThrow("Invalid date");
    expect(google.logins).toBe(0);
  });
});

describe("toGoogleEvent", () => {
  it("turns inclusive all-day dates into Google's exclusive end", () => {
    const event = toGoogleEvent({ key: "k", title: "Exam week", start: "2026-12-30", end: "2026-12-31" });
    expect(event).toMatchObject({ start: { date: "2026-12-30" }, end: { date: "2027-01-01" } });
    expect(event.id).toMatch(/^[a-v0-9]{5,1024}$/);
  });

  it("reads a time without offset as local time and defaults to one hour", () => {
    const local = new Date(2026, 11, 10, 8, 20);
    expect(toGoogleEvent({ key: "k", title: "Exam", start: "2026-12-10T08:20" })).toMatchObject({
      start: { dateTime: local.toISOString() },
      end: { dateTime: new Date(local.getTime() + 3_600_000).toISOString() },
    });
  });

  it("rejects an end before the start, or of the other kind", () => {
    expect(() => toGoogleEvent({ key: "k", title: "X", start: "2026-12-10", end: "2026-12-09" })).toThrow("ends before");
    expect(() => toGoogleEvent({ key: "k", title: "X", start: "2026-12-10", end: "2026-12-10T10:00" })).toThrow("both");
  });
});

describe("deadlineEntry", () => {
  it("ends when the Moodle deadline does", () => {
    const event = { id: 5, name: "Lab 1 is due", activityname: "Lab 1", timesort: 1_796_315_400, url: "https://m.edu/a", course: { fullname: "Networks" } };
    expect(deadlineEntry(event, "https://m.edu")).toEqual({
      key: "https://m.edu|event|5",
      title: "Lab 1",
      start: new Date((1_796_315_400 - 1800) * 1000).toISOString(),
      end: new Date(1_796_315_400 * 1000).toISOString(),
      description: "Networks\nhttps://m.edu/a",
    });
  });
});
