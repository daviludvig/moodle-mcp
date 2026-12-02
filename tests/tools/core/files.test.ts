import { describe, expect, it } from "vitest";
import {
  excerptAround,
  fileNameFromUrl,
  mapWithin,
  matchedTerms,
  parsePageRange,
  parseQuery,
  searchableFiles,
  searchCourseContents,
  searchDiscussions,
  searchPages,
  uniquePath,
} from "../../../src/tools/core/files.js";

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

describe("parsePageRange", () => {
  it("reads a range, a single page or nothing", () => {
    expect(parsePageRange("120-160")).toEqual({ from: 120, to: 160 });
    expect(parsePageRange("7")).toEqual({ from: 7, to: 7 });
    expect(parsePageRange()).toEqual({ from: 1, to: Infinity });
  });

  it("rejects page 0 and backwards ranges", () => {
    expect(() => parsePageRange("0-3")).toThrow("Invalid page range");
    expect(() => parsePageRange("9-3")).toThrow("Invalid page range");
  });
});

describe("parseQuery and matchedTerms", () => {
  it("splits alternatives on | and normalizes case and accents", () => {
    expect(parseQuery("Média Final | final grade |  ")).toEqual([["media", "final"], ["final", "grade"]]);
  });

  it("matches when every word of some alternative starts a word of the text", () => {
    const alternatives = parseQuery("media final | final grade");
    expect(matchedTerms("A média final das provas", alternatives)).toEqual(["media", "final"]);
    expect(matchedTerms("Your final grade is", alternatives)).toEqual(["final", "grade"]);
    expect(matchedTerms("multimedia, finalmente", alternatives)).toBeUndefined();
    expect(matchedTerms("As provas", parseQuery("prova"))).toEqual(["prova"]);
  });

  it("treats regex characters in a query literally", () => {
    expect(matchedTerms("nota (P1+P2)/2", parseQuery("(p1+p2)/2"))).toEqual(["(p1+p2)/2"]);
  });
});

describe("searchPages", () => {
  it("returns matching pages with numbers and flags the ones with the words together", () => {
    const pages = ["Capa", "A média de todos os alunos, no final do curso", "Média final = (P1 + P2) / 2"];
    expect(searchPages(pages, "media final")).toEqual([
      { page: 2, exact: undefined, excerpt: "A média de todos os alunos, no final do curso" },
      { page: 3, exact: true, excerpt: "Média final = (P1 + P2) / 2" },
    ]);
  });

  it("omits the page number for single-page documents", () => {
    expect(searchPages(["Prova 1 dia 10"], "prova")).toEqual([{ page: undefined, exact: undefined, excerpt: "Prova 1 dia 10" }]);
  });
});

describe("searchDiscussions with replies", () => {
  const forum = { course: 7, name: "Dúvidas", cmid: 70 };
  const thread = {
    discussion: 600,
    subject: "Dúvida sobre a prova",
    message: "<p>Vale consulta?</p>",
    userfullname: "Aluno",
    created: 1_700_000_000,
    numreplies: 2,
    posts: [
      { id: 1, subject: "Dúvida sobre a prova", message: "Vale consulta?", author: "Aluno", created: 1_700_000_000 },
      { id: 2, subject: "Re: Dúvida sobre a prova", message: "Concordo", author: "Colega", created: 1_700_000_050 },
      { id: 3, subject: "Re: Dúvida sobre a prova", message: "Sim, uma folha A4 de consulta.", author: "Prof. Ana", created: 1_700_000_100 },
    ],
  };

  it("finds a phrase that is only in a reply and returns the reply's id and author", () => {
    const [hit] = searchDiscussions(forum, [thread], "folha consulta");
    expect(hit).toMatchObject({ discussionid: 600, postid: 3, author: "Prof. Ana" });
    expect(hit.excerpt).toContain("uma folha A4 de consulta");
  });

  it("prefers a post whose text matches over replies that only repeat the subject", () => {
    const [hit] = searchDiscussions(forum, [thread], "prova");
    expect(hit).toMatchObject({ postid: undefined, author: "Aluno", matchingPosts: 3 });
  });
});

describe("searchableFiles", () => {
  it("keeps readable files under the size cap, with their modification time", () => {
    const course = { id: 7, fullname: "C" };
    const files = searchableFiles(course, [
      {
        id: 1,
        name: "S",
        modules: [
          {
            id: 9,
            name: "Material",
            modname: "folder",
            contents: [
              { type: "file", filename: "aula.pdf", fileurl: "https://m.edu/a", filesize: 1000, timemodified: 5 },
              { type: "file", filename: "video.mp4", fileurl: "https://m.edu/v", filesize: 1000 },
              { type: "file", filename: "huge.pdf", fileurl: "https://m.edu/h", filesize: 900 * 1024 * 1024 },
              { type: "url", filename: "site", fileurl: "https://site.edu" },
            ],
          },
        ],
      },
    ]);
    expect(files).toEqual([{ course, cmid: 9, item: "Material", filename: "aula.pdf", url: "https://m.edu/a", timemodified: 5 }]);
  });
});

describe("mapWithin", () => {
  it("runs at most limit at a time and reports what the deadline left unstarted", async () => {
    let running = 0;
    let peak = 0;
    const done: number[] = [];
    const left = await mapWithin([1, 2, 3, 4, 5], 2, Date.now() + 60_000, async (n) => {
      peak = Math.max(peak, ++running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      done.push(n);
    });
    expect(left).toBe(0);
    expect(peak).toBe(2);
    expect(done.sort()).toEqual([1, 2, 3, 4, 5]);
    expect(await mapWithin([1, 2, 3], 2, Date.now() - 1, async () => {})).toBe(3);
  });
});
