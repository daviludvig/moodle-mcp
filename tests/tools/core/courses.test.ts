import { describe, expect, it } from "vitest";
import { extractModuleFiles } from "../../../src/tools/core/courses.js";

describe("extractModuleFiles", () => {
  const sections = [
    {
      id: 1,
      name: "Week 1",
      modules: [
        {
          name: "Slides",
          modname: "resource",
          contents: [{ filename: "slides.pdf", fileurl: "https://moodle.example/slides.pdf", filesize: 1024 }],
        },
        {
          name: "Forum",
          modname: "forum",
          contents: undefined,
        },
      ],
    },
    {
      id: 2,
      name: "Week 2",
      modules: [
        {
          name: "Folder",
          modname: "folder",
          contents: [
            { filename: "a.txt", fileurl: "https://moodle.example/a.txt", filesize: 10 },
            { filename: "b.txt", fileurl: "https://moodle.example/b.txt", filesize: 20 },
          ],
        },
      ],
    },
  ];

  it("flattens files across all sections", () => {
    const files = extractModuleFiles(sections);
    expect(files).toHaveLength(3);
    expect(files[0]).toEqual({
      section: "Week 1",
      module: "Slides",
      moduleType: "resource",
      filename: "slides.pdf",
      url: "https://moodle.example/slides.pdf",
      size: 1024,
    });
  });

  it("skips modules with no contents (e.g. forums)", () => {
    const files = extractModuleFiles(sections);
    expect(files.some((f) => f.moduleType === "forum")).toBe(false);
  });

  it("filters to a single section when sectionid is given", () => {
    const files = extractModuleFiles(sections, 2);
    expect(files).toHaveLength(2);
    expect(files.every((f) => f.section === "Week 2")).toBe(true);
  });

  it("returns an empty array for a section with no matching files", () => {
    expect(extractModuleFiles(sections, 999)).toEqual([]);
  });
});
