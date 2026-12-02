import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { documentKind, documentPages, pdfPages, unzip } from "../../src/moodle/documents.js";

/** A minimal zip archive (what .docx and .pptx files are), deflated or stored. */
function zip(files: Record<string, string>, deflate = true): Uint8Array {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const data = deflate ? deflateRawSync(raw) : raw;
    const fileName = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(fileName.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(0x800, 8);
    entry.writeUInt16LE(deflate ? 8 : 0, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(fileName.length, 28);
    entry.writeUInt32LE(offset, 42);
    parts.push(local, fileName, data);
    central.push(entry, fileName);
    offset += 30 + fileName.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

/** A minimal PDF with one line of text per page. */
function pdf(lines: string[], font = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", show = (line: string) => `(${line})`): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${lines.length} /Kids [${lines.map((_, i) => `${4 + i * 2} 0 R`).join(" ")}] >>`,
    font,
    ...lines.flatMap((line, i) => {
      const content = `BT /F1 12 Tf 10 50 Td ${show(line)} Tj ET`;
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      ];
    }),
  ];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  return Buffer.from(`${out}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
}

const slide = (text: string) => `<p:sld><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p><a:p><a:r><a:t>second line</a:t></a:r></a:p></p:txBody></p:sld>`;

describe("documentKind", () => {
  it("recognizes files by content type or name, Office before plain XML", () => {
    expect(documentKind("application/pdf", "x")).toBe("pdf");
    expect(documentKind("application/vnd.openxmlformats-officedocument.presentationml.presentation", "x")).toBe("pptx");
    expect(documentKind("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "x")).toBe("docx");
    expect(documentKind("", "Aula 1.PPTX")).toBe("pptx");
    expect(documentKind("application/octet-stream", "index.html")).toBe("html");
    expect(documentKind("text/plain", "notes")).toBe("text");
    expect(documentKind("video/mp4", "aula.mp4")).toBeNull();
    expect(documentKind("application/octet-stream", "main.py")).toBe("text");
    expect(documentKind("application/x-sh", "run.sh")).toBe("text");
    expect(documentKind("application/json", "lab.ipynb")).toBe("notebook");
    expect(documentKind("application/vnd.ms-powerpoint", "x")).toBe("ppt");
    expect(documentKind("", "Notas.DOC")).toBe("doc");
    expect(documentKind("application/vnd.oasis.opendocument.text", "x")).toBe("odt");
    expect(documentKind("application/x-zip-compressed", "codigo.zip")).toBe("zip");
    expect(documentKind("application/java-archive", "lib.jar")).toBeNull();
  });
});

describe("unzip", () => {
  it("returns only the wanted entries, deflated or stored", () => {
    for (const deflate of [true, false]) {
      const entries = unzip(zip({ "a.xml": "<a/>", "b.xml": "<b/>" }, deflate), (n) => n === "b.xml");
      expect([...entries.keys()]).toEqual(["b.xml"]);
      expect(entries.get("b.xml")?.toString()).toBe("<b/>");
    }
  });

  it("rejects something that isn't a zip archive", () => {
    expect(() => unzip(Buffer.from("not a zip archive at all, just text"), () => true)).toThrow(/zip/);
  });
});

describe("pdfPages", () => {
  const book = pdf(["Page one", "Page two", "Page three", "Page four"]);

  it("reads every page, or only the ones asked for", async () => {
    expect(await documentPages("pdf", book)).toEqual(["Page one", "Page two", "Page three", "Page four"]);
    expect(await pdfPages(book, { from: 2, to: 3 })).toEqual({ totalPages: 4, pages: ["Page two", "Page three"] });
    expect(await pdfPages(book, { from: 4, to: 99 })).toEqual({ totalPages: 4, pages: ["Page four"] });
  });

  it.each([
    ["Chinese", "GB1", "UniGB-UCS2-H", "期末考试"],
    ["Japanese", "Japan1", "UniJIS-UCS2-H", "期末試験"],
    ["Korean", "Korea1", "UniKS-UCS2-H", "기말고사"],
  ])("reads %s text that relies on the standard character maps", async (_name, ordering, map, text) => {
    const font =
      `<< /Type /Font /Subtype /Type0 /BaseFont /Test /Encoding /${map} /DescendantFonts [<< /Type /Font /Subtype /CIDFontType0 ` +
      `/BaseFont /Test /CIDSystemInfo << /Registry (Adobe) /Ordering (${ordering}) /Supplement 2 >> /FontDescriptor << /Type ` +
      "/FontDescriptor /FontName /Test /Flags 4 /FontBBox [0 0 1000 1000] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >> >>] >>";
    const hex = (line: string) => `<${[...line].map((c) => c.charCodeAt(0).toString(16).padStart(4, "0")).join("")}>`;
    expect((await pdfPages(pdf([text], font, hex))).pages).toEqual([text]);
  });

  it("stops after the page that reaches the limit", async () => {
    expect(await pdfPages(book, { maxChars: 10 })).toEqual({ totalPages: 4, pages: ["Page one", "Page two"] });
  });
});

/** `text` in an encoding Node can read but not write, by inverting the decoder. */
function encode(text: string, encoding: string): Buffer {
  const decoder = new TextDecoder(encoding);
  const bytes = new Map<string, number[]>();
  for (let a = 0x80; a <= 0xff; a++) {
    bytes.set(decoder.decode(Uint8Array.of(a)), [a]);
    for (let b = 0x40; b < 0xff; b++) {
      const c = decoder.decode(Uint8Array.of(a, b));
      if ([...c].length === 1 && !bytes.has(c)) bytes.set(c, [a, b]);
    }
  }
  return Buffer.from([...text].flatMap((c) => (c < "\x80" ? [c.charCodeAt(0)] : (bytes.get(c) ?? [0x3f]))));
}

describe("text encodings", () => {
  it.each([
    ["windows-1251", "Итоговая оценка рассчитывается по результатам экзамена и контрольных работ. Экзамен состоится в понедельник."],
    ["gb18030", "本课程的期末考试将于下周一上午举行，请同学们提前做好复习准备，并携带学生证参加考试。"],
    ["shift_jis", "この授業の期末試験は来週の月曜日に行います。教科書とノートの持ち込みはできません。"],
    ["euc-kr", "이 과목의 기말고사는 다음 주 월요일에 있습니다. 학생증을 꼭 가지고 오시기 바랍니다."],
    ["windows-1252", "A média final é a soma das avaliações. Não haverá prova de recuperação à distância."],
  ])("reads a plain text file saved in %s", async (encoding, text) => {
    expect((await documentPages("text", encode(text, encoding)))[0]).toBe(text);
  });

  it("reads UTF-16 and trusts the encoding an HTML page declares", async () => {
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Prova às 10h", "utf16le")]);
    expect(await documentPages("text", utf16)).toEqual(["Prova às 10h"]);
    const page = Buffer.concat([Buffer.from('<meta charset="windows-1251"><p>'), encode("Экзамен", "windows-1251"), Buffer.from("</p>")]);
    expect(await documentPages("html", page)).toEqual(["Экзамен"]);
  });
});

describe("documentPages", () => {
  it("reads PowerPoint slides in slide order, one paragraph per line", async () => {
    const pptx = zip({
      "ppt/slides/slide10.xml": slide("Ten"),
      "ppt/slides/slide2.xml": slide("Two &amp; more"),
      "ppt/slides/_rels/slide2.xml.rels": "<x/>",
      "ppt/presentation.xml": "<p/>",
    });
    expect(await documentPages("pptx", pptx)).toEqual(["Two & more\nsecond line", "Ten\nsecond line"]);
  });

  it("reads a Word document's paragraphs", async () => {
    const docx = zip({
      "word/document.xml":
        "<w:document><w:body><w:p><w:r><w:t>Média final:</w:t><w:tab/><w:t>MF = (P1+P2)/2</w:t></w:r></w:p>" +
        "<w:p><w:r><w:t>Recuperação</w:t></w:r></w:p></w:body></w:document>",
    });
    expect(await documentPages("docx", docx)).toEqual(["Média final: MF = (P1+P2)/2\nRecuperação"]);
  });

  it("reads OpenDocument text and slides, without the speaker's notes", async () => {
    const odt = zip({ "content.xml": "<office:text><text:h>Título</text:h><text:p>a<text:tab/>b<text:line-break/>c</text:p></office:text>" });
    expect(await documentPages("odt", odt)).toEqual(["Título\na b\nc"]);
    const page = (text: string) => `<draw:page draw:name="p"><text:p>${text}</text:p><presentation:notes><text:p>note</text:p></presentation:notes></draw:page>`;
    expect(await documentPages("odp", zip({ "content.xml": page("Um") + page("Dois") }))).toEqual(["Um", "Dois"]);
  });

  it("lists a zip and reads what it can inside, documents included", async () => {
    const archive = zip({ "src/main.py": "print(1)", "foto.jpg": "...", "pasta/": "", "broken.docx": "not a document", "__MACOSX/x.txt": "junk" });
    expect(await documentPages("zip", archive)).toEqual([
      "Files in the archive:\nsrc/main.py\nfoto.jpg\nbroken.docx",
      "src/main.py\nprint(1)",
      "broken.docx\n(could not be read)",
    ]);
  });

  it("skips what a zip can't hold in memory and reads the rest", () => {
    const archive = Buffer.from(zip({ "huge.txt": "x", "ok.txt": "fine" }));
    archive.writeUInt32LE(0x7fffffff, archive.indexOf("huge.txt", archive.indexOf(Buffer.from("504b0102", "hex"))) - 46 + 24); // declared size
    expect([...unzip(archive, () => true).keys()]).toEqual(["ok.txt"]);
  });

  it("reads a notebook's cells without their outputs", async () => {
    const notebook = { cells: [{ cell_type: "markdown", source: ["# Aula\n", "texto"] }, { cell_type: "code", source: "x = 1", outputs: [{ data: "AAAA" }] }] };
    expect(await documentPages("notebook", Buffer.from(JSON.stringify(notebook)))).toEqual(["[markdown]\n# Aula\ntexto\n\n[code]\nx = 1"]);
  });

  it("reads HTML and plain text as one page", async () => {
    expect(await documentPages("html", Buffer.from("<p>Prova <b>1</b></p>"))).toEqual(["Prova 1"]);
    expect(await documentPages("text", Buffer.from("linha"))).toEqual(["linha"]);
  });
});
