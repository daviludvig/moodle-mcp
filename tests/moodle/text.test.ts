import { describe, expect, it } from "vitest";
import { htmlToText, linkedMaterial, safeFileName } from "../../src/moodle/text.js";

describe("htmlToText", () => {
  it("keeps paragraph and list structure", () => {
    expect(htmlToText("<p>Prova 1</p><ul><li>Cap. 1</li><li>Cap. 2</li></ul>")).toBe("Prova 1\n\n- Cap. 1\n- Cap. 2");
  });

  it("drops scripts, styles and tags", () => {
    expect(htmlToText('<style>p{}</style><script>x()</script><b>Dia <a href="#">10</a></b>')).toBe("Dia 10");
  });

  it("decodes named and numeric entities", () => {
    expect(htmlToText("A &amp; B&nbsp;&lt;3 &#233; &#xE7; &unknown;")).toBe("A & B <3 é ç &unknown;");
  });

  it("turns <br> into line breaks and collapses blank lines", () => {
    expect(htmlToText("a<br>b<br/><br/><br/><br/>c")).toBe("a\nb\n\nc");
  });
});

describe("safeFileName", () => {
  it("replaces characters Windows forbids", () => {
    expect(safeFileName('a<b>c:d"e/f\\g|h?i*j')).toBe("a_b_c_d_e_f_g_h_i_j");
  });

  it("strips trailing dots and spaces, and never returns an empty name", () => {
    expect(safeFileName("Semana 1. ")).toBe("Semana 1");
    expect(safeFileName("...")).toBe("file");
  });
});

describe("htmlToText indentation", () => {
  it("drops the HTML source indentation around line breaks", () => {
    expect(htmlToText("<div>\n      Prova 1\n    </div>\n    <div>  Sala 3</div>")).toBe("Prova 1\n\nSala 3");
  });
});

describe("HTML entities", () => {
  it("decodes the names old editors write, keeping upper and lower case apart", () => {
    expect(htmlToText("Avalia&ccedil;&atilde;o &ndash; &Uuml;bung &uuml;ber &euro;5 &#1069; &laquo;&frac12;&raquo;")).toBe(
      "Avaliação – Übung über €5 Э «½»"
    );
    expect(htmlToText("R&D &unknown; a&nbsp;b")).toBe("R&D &unknown; a b");
  });
});

describe("links", () => {
  const html =
    '<p>See <a class="x" href="https://docs.google.com/document/d/A/edit?a=1&amp;b=2" target="_blank"><b>the notes</b></a> and ' +
    '<a href="https://site.example/">https://site.example/</a></p><iframe width="5" src="https://www.youtube.com/embed/abc"></iframe>';

  it("keeps addresses only when asked", () => {
    expect(htmlToText(html)).toBe("See the notes and https://site.example/");
    expect(htmlToText(html, { links: true })).toBe(
      "See the notes (https://docs.google.com/document/d/A/edit?a=1&b=2) and https://site.example/\n (embedded: https://www.youtube.com/embed/abc)".replace("\n ", "\n")
    );
  });

  it("finds the Drive and YouTube material in a description", () => {
    expect(linkedMaterial(html + html)).toEqual(["https://docs.google.com/document/d/A/edit?a=1&b=2", "https://www.youtube.com/embed/abc"]);
  });
});
