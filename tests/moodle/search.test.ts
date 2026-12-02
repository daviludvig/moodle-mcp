import { describe, expect, it } from "vitest";
import { excerptAround, findMatch, normalizeForSearch, parseQuery } from "../../src/moodle/search.js";

const finds = (text: string, query: string, anywhere = false) => findMatch(text, parseQuery(query, anywhere)) !== undefined;

describe("search in any language", () => {
  it.each([
    ["Portuguese", "A média final é calculada assim", "media final"],
    ["German ß", "in der Straße 5", "strasse"],
    ["Danish ø, æ", "Prøve og læsning", "prove laesning"],
    ["Polish ł", "Opis układu", "ukladu"],
    ["Vietnamese đ", "Điểm cuối kỳ", "diem cuoi ky"],
    ["Turkish dotted and dotless i", "İstatistik SINAV TARİHİ", "istatistik sınav tarihi"],
    ["Russian ё", "Зачёт по всем темам", "зачет"],
    ["Greek accents and final sigma", "Η τελική εξέταση του μαθήματος", "τελικη μαθηματοσ"],
    ["Arabic article and vowel marks", "سيكون الاِمتِحانُ يوم الأحد", "امتحان"],
    ["Hebrew article", "הבחינה הסופית", "בחינה"],
    ["Hindi", "अंतिम परीक्षा सोमवार को होगी", "परीक्षा"],
    ["Chinese", "本课程的期末考试将于周一举行", "期末考试"],
    ["Japanese", "この授業の期末試験は月曜日", "期末試験"],
    ["Japanese full-width letters", "レポートはＰＤＦで提出、第１章", "pdf 第1章"],
    ["Korean", "최종성적은 기말고사로 정합니다", "성적 기말고사"],
    ["Thai", "การสอบปลายภาคจะมีขึ้นวันจันทร์", "สอบปลายภาค"],
    ["PDF ligatures", "The ﬁnal grade and coeﬃcient", "final coefficient"],
    ["a word hyphenated across lines", "o resultado da ava-\nliação final", "avaliacao"],
    ["an invisible soft hyphen", "Prü­fung am Montag", "prüfung"],
  ])("%s", (_name, text, query) => {
    expect(finds(text, query)).toBe(true);
  });
});

describe("parseQuery and findMatch", () => {
  it("needs every word of one of the alternatives separated by |", () => {
    expect(finds("Your final grade is here", "media final | final grade")).toBe(true);
    expect(finds("Your final answer", "media final | final grade")).toBe(false);
    expect(parseQuery("  |  ")).toEqual([]);
  });

  it("matches from the start of a word, and inside longer words only when asked", () => {
    expect(finds("As provas", "prova")).toBe(true);
    expect(finds("multimedia", "media")).toBe(false);
    expect(finds("Abschlussprüfung am Montag", "Prüfung")).toBe(false);
    expect(finds("Abschlussprüfung am Montag", "Prüfung", true)).toBe(true);
    expect(finds("this thing", "his", true)).toBe(false); // too short to mean anything inside a word
  });

  it("doesn't find a number inside another", () => {
    expect(finds("Exam 12", "exam 2")).toBe(false);
    expect(finds("lista2.pdf", "lista 2")).toBe(true);
  });

  it("prefers the alternative whose words appear together", () => {
    expect(findMatch("média de todos no final", parseQuery("media final"))?.exact).toBe(false);
    expect(findMatch("a média\n final é", parseQuery("outra coisa | media final"))?.exact).toBe(true);
  });

  it("treats regex characters in a query literally", () => {
    expect(finds("nota (P1+P2)/2", "(p1+p2)/2")).toBe(true);
    expect(finds("nota P1", "(p1")).toBe(false);
  });
});

describe("excerptAround", () => {
  const word = (q: string) => parseQuery(q)[0].words[0];

  it("cuts around the first match, also where normalizing changes the text's length", () => {
    for (const filler of ["palavra ", "가나다 ", "ß ﬁ ", "の"]) {
      const text = `${filler.repeat(300)} alvo ${filler.repeat(300)}`;
      const excerpt = excerptAround(text, word("alvo"));
      expect(excerpt).toContain("alvo");
      expect(excerpt.length).toBeLessThan(260);
      expect(excerpt.startsWith("...") && excerpt.endsWith("...")).toBe(true);
    }
  });

  it("keeps short texts whole", () => {
    expect(excerptAround("Prova  na\nsexta", word("sexta"))).toBe("Prova na sexta");
  });
});

describe("normalizeForSearch", () => {
  it("is fast enough for a whole book", () => {
    const book = "Capítulo sobre avaliação e coeﬁciente. ".repeat(50_000); // 2 million characters
    const started = Date.now();
    normalizeForSearch(book);
    expect(Date.now() - started).toBeLessThan(3000);
  });
});
