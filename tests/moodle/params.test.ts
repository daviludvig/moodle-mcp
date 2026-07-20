import { describe, expect, it } from "vitest";
import { buildMoodleParams } from "../../src/moodle/params.js";

describe("buildMoodleParams", () => {
  it("passes flat scalar params through unchanged", () => {
    expect(buildMoodleParams({ courseid: 1809, name: "test", active: true })).toEqual({
      courseid: "1809",
      name: "test",
      active: "true",
    });
  });

  it("serializes arrays with bracket-index notation", () => {
    expect(buildMoodleParams({ courseids: [1, 2, 3] })).toEqual({
      "courseids[0]": "1",
      "courseids[1]": "2",
      "courseids[2]": "3",
    });
  });

  it("serializes nested objects with bracket-key notation", () => {
    expect(buildMoodleParams({ options: { timestart: 100, timeend: 200 } })).toEqual({
      "options[timestart]": "100",
      "options[timeend]": "200",
    });
  });

  it("serializes arrays of objects (Moodle's events[courseids][] style)", () => {
    expect(buildMoodleParams({ events: { courseids: [1, 2] } })).toEqual({
      "events[courseids][0]": "1",
      "events[courseids][1]": "2",
    });
  });

  it("omits undefined values instead of stringifying them", () => {
    expect(buildMoodleParams({ courseid: 1, userid: undefined })).toEqual({ courseid: "1" });
  });
});
