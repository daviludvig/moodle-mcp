import { inflateRawSync } from "node:zlib";
import { extractText } from "unpdf";
import { htmlToText } from "./text.js";

export type DocumentKind = "pdf" | "pptx" | "docx" | "html" | "text";

/** Which kind of readable document a file is, from its content type or name; null if unreadable. */
export function documentKind(contentType: string, name: string): DocumentKind | null {
  if (contentType.includes("pdf") || /\.pdf$/i.test(name)) return "pdf";
  // Office types contain "xml" ("openxmlformats"), so check them before plain text.
  if (contentType.includes("presentationml") || /\.pptx$/i.test(name)) return "pptx";
  if (contentType.includes("wordprocessingml") || /\.docx$/i.test(name)) return "docx";
  if (contentType.includes("html") || /\.html?$/i.test(name)) return "html";
  if (/^text\/|json|xml|csv/.test(contentType) || /\.(txt|md|csv|json)$/i.test(name)) return "text";
  return null;
}

const MAX_UNZIPPED_BYTES = 50 * 1024 * 1024;

/** The entries of a zip archive whose names pass `wanted` (.docx and .pptx files are zip archives). */
export function unzip(bytes: Uint8Array, wanted: (name: string) => boolean): Map<string, Buffer> {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The central directory's end record sits in the last 64 KB (22 bytes plus an optional comment).
  let end = buf.length - 22;
  while (end >= 0 && end >= buf.length - 65_557 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || buf.readUInt32LE(end) !== 0x06054b50) throw new Error("Not a zip archive.");

  const entries = new Map<string, Buffer>();
  let p = buf.readUInt32LE(end + 16);
  for (let i = buf.readUInt16LE(end + 10); i > 0; i--) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("Corrupt zip archive.");
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLength = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLength);
    p += 46 + nameLength + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    if (!wanted(name)) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    if (method === 0) entries.set(name, data);
    else if (method === 8) entries.set(name, inflateRawSync(data, { maxOutputLength: MAX_UNZIPPED_BYTES }));
  }
  return entries;
}

/** Text of Word/PowerPoint XML, one line per paragraph. */
function officeXmlToText(xml: string): string {
  return htmlToText(xml.replace(/<\/[wa]:p>|<[wa]:br\/>/g, "\n").replace(/<w:tab\/>/g, " "));
}

/** A document's text: one entry per page (PDF) or slide (PowerPoint), a single entry otherwise. */
export async function documentPages(kind: DocumentKind, bytes: Uint8Array): Promise<string[]> {
  switch (kind) {
    case "pdf":
      // pdf.js takes ownership of the buffer, so hand it a copy.
      return (await extractText(bytes.slice(), { mergePages: false })).text;
    case "pptx": {
      const slides = unzip(bytes, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
      const number = (n: string) => Number(/(\d+)\.xml$/.exec(n)?.[1]);
      return [...slides.keys()].sort((a, b) => number(a) - number(b)).map((n) => officeXmlToText(slides.get(n)!.toString("utf8")));
    }
    case "docx": {
      const doc = unzip(bytes, (n) => n === "word/document.xml").get("word/document.xml");
      return [doc ? officeXmlToText(doc.toString("utf8")) : ""];
    }
    case "html":
      return [htmlToText(new TextDecoder().decode(bytes))];
    case "text":
      return [new TextDecoder().decode(bytes)];
  }
}
