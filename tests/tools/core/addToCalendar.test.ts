import { describe, expect, it } from "vitest";
import { eventLink, subscribeLink } from "../../../src/tools/core/addToCalendar.js";

const params = (link: string) => Object.fromEntries(new URL(link).searchParams);

describe("subscribeLink", () => {
  it("hands Google the Moodle calendar's address as one webcal parameter", () => {
    const link = subscribeLink("google", "https://moodle.example.edu", 42, "tok");
    expect(link.startsWith("https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2F")).toBe(true);
    expect(params(link)).toEqual({
      cid: "webcal://moodle.example.edu/calendar/export_execute.php?userid=42&authtoken=tok&preset_what=all&preset_time=custom",
    });
  });
});

describe("Outlook", () => {
  it("subscribes to the Moodle calendar, in the personal or the university Outlook", () => {
    const link = subscribeLink("outlook", "https://moodle.example.edu", 42, "tok");
    expect(link.startsWith("https://outlook.live.com/calendar/0/addfromweb?url=https%3A%2F%2F")).toBe(true);
    expect(params(link)).toEqual({
      url: "https://moodle.example.edu/calendar/export_execute.php?userid=42&authtoken=tok&preset_what=all&preset_time=custom",
      name: "Moodle",
    });
    expect(subscribeLink("outlook_work", "https://moodle.example.edu", 42, "tok")).toContain("https://outlook.office.com/");
  });

  it("fills in an event", () => {
    expect(params(eventLink("outlook", { title: "Prova 1", start: "2026-12-10T08:20:00Z", description: "Sala 5" }))).toEqual({
      path: "/calendar/action/compose",
      rru: "addevent",
      subject: "Prova 1",
      startdt: "2026-12-10T08:20:00Z",
      enddt: "2026-12-10T09:20:00Z",
      body: "Sala 5",
    });
    expect(params(eventLink("outlook", { title: "X", start: "2026-12-30" }))).toMatchObject({
      startdt: "2026-12-30",
      enddt: "2026-12-31",
      allday: "true",
    });
  });
});

describe("eventLink", () => {
  it("fills in an event, reading a time without offset as local and defaulting to one hour", () => {
    const compact = (d: Date) => d.toISOString().replace(/[-:]|\.\d+/g, "");
    const link = eventLink("google", { title: "Prova 1 & revisão + dúvidas", start: "2026-12-10T08:20", description: "Cap. 1\nSala 5" });
    expect(params(link)).toEqual({
      action: "TEMPLATE",
      text: "Prova 1 & revisão + dúvidas",
      dates: `${compact(new Date(2026, 11, 10, 8, 20))}/${compact(new Date(2026, 11, 10, 9, 20))}`,
      details: "Cap. 1\nSala 5",
    });
    expect(link).not.toContain("+");
  });

  it("turns inclusive all-day dates into Google's exclusive end", () => {
    expect(params(eventLink("google", { title: "X", start: "2026-12-30", end: "2026-12-31" })).dates).toBe("20261230/20270101");
    expect(params(eventLink("google", { title: "X", start: "2026-12-30" })).dates).toBe("20261230/20261231");
  });

  it("rejects impossible dates", () => {
    expect(() => eventLink("google", { title: "X", start: "2026-99-99" })).toThrow("invalid date");
    expect(() => eventLink("google", { title: "X", start: "2026-12-10", end: "2026-12-09" })).toThrow("ends before");
    expect(() => eventLink("google", { title: "X", start: "2026-12-10", end: "2026-12-10T10:00" })).toThrow("both");
  });
});
