import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { detect } from "chardet";
import { getDocumentProxy } from "unpdf";
import { projectRoot } from "../env.js";
import { docText, pptText } from "./oldOffice.js";
import { htmlToText } from "./text.js";

export type DocumentKind = "pdf" | "pptx" | "docx" | "ppt" | "doc" | "odp" | "odt" | "zip" | "notebook" | "html" | "text";

// Plain text whatever its content type says: teachers share code, and browsers don't know most of these.
const TEXT_FILE =
  /\.(txt|md|csv|tsv|json|xml|ya?ml|toml|ini|log|srt|vtt|tex|bib|css|c|h|cc|cpp|cxx|hpp|cs|java|kt|scala|go|rs|swift|py|rb|php|pl|pm|lua|r|jl|m|sh|bash|bat|ps1|sql|js|mjs|ts|tsx|jsx|hs|ml|lisp|clj|scm|el|erl|ex|prolog|pas|f90|f95|asm|s|vhdl?|sv|ino|gradle|makefile|dot|g4)$|(^|\/)makefile$/i;

/** Which kind of readable document a file is, from its content type or name; null if unreadable. */
export function documentKind(contentType: string, name: string): DocumentKind | null {
  if (contentType.includes("pdf") || /\.pdf$/i.test(name)) return "pdf";
  // Office types contain "xml" ("openxmlformats"), so check them before plain text.
  if (contentType.includes("presentationml") || /\.pptx$/i.test(name)) return "pptx";
  if (contentType.includes("wordprocessingml") || /\.docx$/i.test(name)) return "docx";
  if (contentType.includes("opendocument.presentation") || /\.odp$/i.test(name)) return "odp";
  if (contentType.includes("opendocument.text") || /\.odt$/i.test(name)) return "odt";
  if (contentType.includes("ms-powerpoint") || /\.(ppt|pps)$/i.test(name)) return "ppt";
  if (contentType.includes("msword") || /\.doc$/i.test(name)) return "doc";
  if (/\.zip$/i.test(name) || /^application\/(x-)?zip/.test(contentType)) return "zip";
  if (/\.ipynb$/i.test(name)) return "notebook";
  if (contentType.includes("html") || /\.html?$/i.test(name)) return "html";
  if (/^text\/|json|csv|[/+]xml\b/.test(contentType) || TEXT_FILE.test(name)) return "text";
  return null;
}

const MAX_UNZIPPED_BYTES = 100 * 1024 * 1024;

/** The entries of a zip archive whose names pass `wanted` (.docx, .pptx and OpenDocument files are zip archives). */
export function unzip(bytes: Uint8Array, wanted: (name: string) => boolean): Map<string, Buffer> {
  let room = MAX_UNZIPPED_BYTES; // for all the entries together: a small archive can hide gigabytes
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The central directory's end record sits in the last 64 KB (22 bytes plus an optional comment).
  let end = buf.length - 22;
  while (end >= 0 && end >= buf.length - 65_557 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || buf.readUInt32LE(end) !== 0x06054b50) throw new Error("Not a zip archive.");

  const entries = new Map<string, Buffer>();
  let p = buf.readUInt32LE(end + 16);
  for (let i = buf.readUInt16LE(end + 10); i > 0; i--) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("Corrupt zip archive.");
    const p0 = p;
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLength = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const rawName = buf.subarray(p + 46, p + 46 + nameLength);
    const name = flags & 0x800 ? rawName.toString("utf8") : decodeText(rawName);
    p += 46 + nameLength + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
    if (flags & 1 || !wanted(name)) continue; // bit 1: encrypted
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    // The declared size skips what doesn't fit; the limit holds even if that size is a lie.
    if ((method !== 0 && method !== 8) || buf.readUInt32LE(p0 + 24) > room) continue;
    const content = method === 0 ? data : inflateRawSync(data, { maxOutputLength: room + 1 });
    entries.set(name, content);
    room -= content.length;
  }
  return entries;
}

const MAX_ZIP_ENTRIES_READ = 200;

/** What's in a zip archive: first the list of files, then the text of each one that can be read. */
async function zipPages(bytes: Uint8Array): Promise<string[]> {
  const names: string[] = [];
  const files = unzip(bytes, (name) => {
    if (name.endsWith("/") || /(^|\/)(__MACOSX|\.git|node_modules)\//.test(name)) return false;
    names.push(name);
    const kind = documentKind("", name);
    return kind !== null && kind !== "zip" && names.length <= MAX_ZIP_ENTRIES_READ;
  });
  const pages = [`Files in the archive:\n${names.join("\n")}`];
  for (const [name, content] of files) {
    try {
      const text = (await documentPages(documentKind("", name) as DocumentKind, content)).join("\n\n");
      pages.push(`${name}\n${text}`);
    } catch {
      pages.push(`${name}\n(could not be read)`);
    }
  }
  return pages;
}

/** The cells of a Jupyter notebook, without their outputs. */
function notebookText(json: string): string {
  const { cells } = JSON.parse(json) as { cells?: Array<{ cell_type: string; source: string | string[] }> };
  return (cells ?? []).map((c) => `[${c.cell_type}]\n${[c.source].flat().join("")}`).join("\n\n");
}

/** Text of OpenDocument XML, one line per paragraph or heading. */
function openDocumentToText(xml: string): string {
  return htmlToText(xml.replace(/<text:line-break\/>|<\/text:(p|h)>/g, "\n").replace(/<text:(tab|s)\b[^>]*\/>/g, " "));
}

/** Text in whatever encoding it was saved: older files are often in a regional one, not UTF-8. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    const sample = bytes.subarray(0, 64 * 1024);
    const declared = /charset=["']?([\w-]+)/i.exec(new TextDecoder("latin1").decode(sample.subarray(0, 2048)))?.[1];
    for (const encoding of [declared, detect(sample)]) {
      try {
        if (encoding && !/^utf-?8$/i.test(encoding)) return new TextDecoder(encoding).decode(bytes);
      } catch {
        // a name TextDecoder doesn't know
      }
    }
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Text of Word/PowerPoint XML, one line per paragraph. */
function officeXmlToText(xml: string): string {
  return htmlToText(xml.replace(/<\/[wa]:p>|<[wa]:br\/>/g, "\n").replace(/<w:tab\/>/g, " "));
}

/**
 * Text of a PDF's pages from `from` to `to` (1-based), stopping after the page that reaches `maxChars`:
 * extracting a whole 50 MB book takes most of a minute.
 */
export async function pdfPages(
  bytes: Uint8Array,
  { from = 1, to = Infinity, maxChars = Infinity } = {}
): Promise<{ totalPages: number; pages: string[] }> {
  // The character maps Chinese, Japanese and Korean PDFs rely on; `npm run build` puts them there.
  const cMapUrl = `${path.join(projectRoot, "dist", "cmaps")}/`;
  const pdf = await getDocumentProxy(bytes.slice(), { cMapUrl, cMapPacked: true }); // a copy: pdf.js takes the buffer
  try {
    const pages: string[] = [];
    let chars = 0;
    for (let n = from; n <= Math.min(to, pdf.numPages) && chars < maxChars; n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent();
      const text = items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join("");
      pages.push(text);
      chars += text.length;
    }
    return { totalPages: pdf.numPages, pages };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

/** A document's text: one entry per page (PDF), slide (presentations) or file (zip), a single entry otherwise. */
export async function documentPages(kind: DocumentKind, bytes: Uint8Array): Promise<string[]> {
  switch (kind) {
    case "pdf":
      return (await pdfPages(bytes)).pages;
    case "pptx": {
      const slides = unzip(bytes, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
      const number = (n: string) => Number(/(\d+)\.xml$/.exec(n)?.[1]);
      return [...slides.keys()].sort((a, b) => number(a) - number(b)).map((n) => officeXmlToText(slides.get(n)!.toString("utf8")));
    }
    case "docx": {
      const doc = unzip(bytes, (n) => n === "word/document.xml").get("word/document.xml");
      return [doc ? officeXmlToText(doc.toString("utf8")) : ""];
    }
    case "odp":
    case "odt": {
      const content = unzip(bytes, (n) => n === "content.xml").get("content.xml")?.toString("utf8") ?? "";
      if (kind === "odt") return [openDocumentToText(content)];
      return content.split(/<draw:page\b/).slice(1).map((page) => openDocumentToText(`<draw:page${page.replace(/<presentation:notes[\s\S]*?<\/presentation:notes>/g, "")}`));
    }
    case "ppt":
      return pptText(Buffer.from(bytes));
    case "doc":
      return [docText(Buffer.from(bytes))];
    case "zip":
      return zipPages(bytes);
    case "notebook":
      return [notebookText(decodeText(bytes))];
    case "html":
      return [htmlToText(decodeText(bytes))];
    case "text":
      return [decodeText(bytes)];
  }
}
