import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { documentKind, documentPages, unzip } from "../../src/moodle/documents.js";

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

  it("reads HTML and plain text as one page", async () => {
    expect(await documentPages("html", Buffer.from("<p>Prova <b>1</b></p>"))).toEqual(["Prova 1"]);
    expect(await documentPages("text", Buffer.from("linha"))).toEqual(["linha"]);
  });
});
