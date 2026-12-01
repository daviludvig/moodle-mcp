import { describe, expect, it } from "vitest";
import { describeUpdates } from "../../../src/tools/core/overview.js";

describe("describeUpdates", () => {
  const sections = [{ id: 1, name: "Semana 1", modules: [{ id: 10, name: "Slides", modname: "resource" }] }];

  it("names changed modules from the course contents", () => {
    const result = describeUpdates(sections, [
      { contextlevel: "module", id: 10, updates: [{ name: "fileslist" }, { name: "configuration" }] },
    ]);
    expect(result).toEqual([
      { cmid: 10, name: "Slides", type: "resource", section: "Semana 1", changed: ["fileslist", "configuration"] },
    ]);
  });

  it("keeps modules the student can't see, and skips non-module contexts", () => {
    const result = describeUpdates(sections, [
      { contextlevel: "module", id: 99, updates: [{ name: "grades" }] },
      { contextlevel: "course", id: 1, updates: [{ name: "x" }] },
    ]);
    expect(result).toEqual([
      { cmid: 99, name: "(hidden item 99)", type: undefined, section: undefined, changed: ["grades"] },
    ]);
  });
});
