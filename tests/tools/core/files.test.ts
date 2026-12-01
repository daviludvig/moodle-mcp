import { describe, expect, it } from "vitest";
import { excerptAround, fileNameFromUrl, searchCourseContents, searchDiscussions, uniquePath } from "../../../src/tools/core/files.js";

describe("fileNameFromUrl", () => {
  it("decodes the last path segment", () => {
    expect(
      fileNameFromUrl("https://m.edu/webservice/pluginfile.php/1/mod_resource/content/0/Aula%201.pdf?forcedownload=1")
    ).toBe("Aula 1.pdf");
  });

  it("replaces characters Windows forbids in file names", () => {
    expect(fileNameFromUrl("https://m.edu/pluginfile.php/1/a%3Fb%3Ac.pdf")).toBe("a_b_c.pdf");
  });

  it("keeps a malformed escape as-is", () => {
    expect(fileNameFromUrl("https://m.edu/pluginfile.php/1/100%.pdf")).toBe("100%.pdf");
  });
});

describe("searchCourseContents", () => {
  const course = { id: 7, fullname: "Cálculo I" };
  const sections = [
    {
      id: 1,
      name: "Semana 3",
      summary: "<p>Derivadas</p>",
      modules: [
        {
          id: 101,
          name: "Slides da aula",
          modname: "resource",
          contents: [{ type: "file", filename: "regra-da-cadeia.pdf", fileurl: "https://m.edu/f/1" }],
        },
        { id: 102, name: "Lista de exercícios", modname: "assign" },
      ],
    },
    {
      id: 2,
      name: "Semana 4",
      modules: [{ id: 201, name: "Integrais", modname: "page", description: "<p>Introdução</p>" }],
    },
  ];

  it("matches all words across section, name, description and file names, ignoring accents", () => {
    const hits = searchCourseContents(course, sections, "derivadas CADEIA");
    expect(hits).toEqual([
      {
        courseid: 7,
        course: "Cálculo I",
        section: "Semana 3",
        cmid: 101,
        name: "Slides da aula",
        type: "resource",
        files: [{ filename: "regra-da-cadeia.pdf", url: "https://m.edu/f/1" }],
      },
    ]);
  });

  it("returns every item of a matching section", () => {
    expect(searchCourseContents(course, sections, "semana 3").map((h) => h.cmid)).toEqual([101, 102]);
  });

  it("searches module descriptions", () => {
    expect(searchCourseContents(course, sections, "introducao").map((h) => h.cmid)).toEqual([201]);
  });

  it("returns nothing for a blank query", () => {
    expect(searchCourseContents(course, sections, "   ")).toEqual([]);
  });
});

describe("uniquePath", () => {
  it("numbers repeated names, case-insensitively", () => {
    const used = new Set<string>();
    expect(uniquePath("C:/d/Aula.pdf", used)).toBe("C:/d/Aula.pdf");
    expect(uniquePath("C:/d/aula.pdf", used)).toBe("C:/d/aula (2).pdf");
    expect(uniquePath("C:/d/Aula.pdf", used)).toBe("C:/d/Aula (3).pdf");
  });
});

describe("searchDiscussions", () => {
  const forum = { course: 7, name: "Avisos", cmid: 70 };
  const discussions = [
    {
      discussion: 501,
      subject: "Prova 2",
      message: "<p>A prova vai cobrir <b>interpolação</b> polinomial e splines.</p>",
      userfullname: "Prof. Ana",
      created: 1_700_000_000,
    },
    { discussion: 502, subject: "Sala nova", message: "<p>Aula no lab 3.</p>", created: 1_700_000_100 },
  ];

  it("matches subject and opening post, ignoring accents, and returns the discussion id", () => {
    const hits = searchDiscussions(forum, discussions, "interpolacao prova");
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ courseid: 7, forum: "Avisos", forumCmid: 70, discussionid: 501, author: "Prof. Ana" });
    expect(hits[0].excerpt).toContain("interpolação polinomial");
  });

  it("returns nothing when a word is missing or the query is blank", () => {
    expect(searchDiscussions(forum, discussions, "interpolacao lab")).toEqual([]);
    expect(searchDiscussions(forum, discussions, " ")).toEqual([]);
  });
});

describe("excerptAround", () => {
  it("cuts around the first matching word and marks the cuts", () => {
    const text = `${"a".repeat(200)} alvo ${"b".repeat(200)}`;
    const excerpt = excerptAround(text, ["alvo"]);
    expect(excerpt.startsWith("...")).toBe(true);
    expect(excerpt.endsWith("...")).toBe(true);
    expect(excerpt).toContain("alvo");
  });

  it("keeps short texts whole", () => {
    expect(excerptAround("Prova  na\nsexta", ["prova"])).toBe("Prova na sexta");
  });
});
