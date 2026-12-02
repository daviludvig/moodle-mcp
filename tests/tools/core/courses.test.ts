import { describe, expect, it } from "vitest";
import { courseOutline, extractModuleFiles } from "../../../src/tools/core/courses.js";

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

describe("courseOutline", () => {
  it("lists sections, items with type and cmid, short descriptions and files", () => {
    const outline = courseOutline([
      {
        id: 1,
        name: "Plano de Ensino",
        summary: "<p>Leia antes da <b>primeira</b> aula</p>",
        modules: [
          {
            id: 10,
            name: "Plano de ensino 2026",
            modname: "resource",
            description: "<p>Versão aprovada</p>",
            contents: [{ type: "file", filename: "plano.pdf", fileurl: "https://m.edu/f/plano.pdf", filesize: 204_800 }],
          },
          { id: 11, name: "Site da disciplina", modname: "url", contents: [{ type: "url", fileurl: "https://site.edu" }] },
        ],
      },
    ]);
    expect(outline).toBe(
      [
        "## Plano de Ensino (section 1)",
        "Leia antes da primeira aula",
        "- Plano de ensino 2026 [resource, cmid 10]: Versão aprovada",
        "  - plano.pdf (200 KB): https://m.edu/f/plano.pdf",
        "- Site da disciplina [url, cmid 11]",
        "  - link: https://site.edu",
      ].join("\n")
    );
  });

  it("caps the files listed per item", () => {
    const contents = Array.from({ length: 20 }, (_, i) => ({ type: "file", filename: `f${i}.pdf`, fileurl: `https://m.edu/${i}` }));
    const outline = courseOutline([{ id: 1, name: "S", modules: [{ id: 2, name: "Pasta", modname: "folder", contents }] }]);
    expect(outline).toContain("...and 5 more files");
    expect(outline).not.toContain("f15.pdf");
  });
});
