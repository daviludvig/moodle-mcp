// Text of the Office formats from before 2007 (.doc and .ppt). Both are "compound files": a small
// file system inside the file, whose streams hold the document. Formats: Microsoft's [MS-CFB], [MS-DOC]
// and [MS-PPT].

const END_OF_CHAIN = 0xfffffffa; // from here up, sector numbers are special values

/** The streams of a compound file, by name. */
export function compoundStreams(file: Buffer): Map<string, Buffer> {
  if (file.length < 512 || file.readUInt32BE(0) !== 0xd0cf11e0) throw new Error("Not an old Office file.");
  const sectorSize = 1 << file.readUInt16LE(30);
  const miniSize = 1 << file.readUInt16LE(32);
  const miniCutoff = file.readUInt32LE(56);
  const sector = (n: number) => file.subarray((n + 1) * sectorSize, (n + 2) * sectorSize);
  const numbers = (b: Buffer) => Array.from({ length: Math.floor(b.length / 4) }, (_, i) => b.readUInt32LE(i * 4));

  // The table of sector chains: 109 of its sectors are listed in the header, the others in a chain of their own.
  const tableSectors = numbers(file.subarray(76, 512));
  for (let n = file.readUInt32LE(68), guard = 0; n < END_OF_CHAIN && guard < 10_000; guard++) {
    const list = numbers(sector(n));
    n = list.pop() ?? END_OF_CHAIN;
    tableSectors.push(...list);
  }
  const next = tableSectors.filter((n) => n < END_OF_CHAIN).flatMap((n) => numbers(sector(n)));
  const read = (start: number, table: number[], part: (n: number) => Buffer) => {
    const parts: Buffer[] = [];
    for (let n = start; n < END_OF_CHAIN && n !== undefined && parts.length <= table.length; n = table[n]) parts.push(part(n));
    return Buffer.concat(parts);
  };

  const directory = read(file.readUInt32LE(48), next, sector);
  const entries = Array.from({ length: Math.floor(directory.length / 128) }, (_, i) => {
    const e = directory.subarray(i * 128, (i + 1) * 128);
    const name = e.toString("utf16le", 0, Math.max(0, e.readUInt16LE(64) - 2));
    return { name, type: e[66], start: e.readUInt32LE(116), size: e.readUInt32LE(120) };
  });
  const root = entries.find((e) => e.type === 5);
  // Streams smaller than the cutoff live in smaller sectors, inside the root entry's stream.
  const mini = root ? read(root.start, next, sector) : Buffer.alloc(0);
  const miniNext = numbers(read(file.readUInt32LE(60), next, sector));
  return new Map(
    entries
      .filter((e) => e.type === 2)
      .map((e) => {
        const small = e.size < miniCutoff;
        const data = small
          ? read(e.start, miniNext, (n) => mini.subarray(n * miniSize, (n + 1) * miniSize))
          : read(e.start, next, sector);
        return [e.name, data.subarray(0, e.size)];
      })
  );
}

const latin = new TextDecoder("windows-1252");

/** Text of a .doc file. */
export function docText(file: Buffer): string {
  const streams = compoundStreams(file);
  const main = streams.get("WordDocument");
  const table = main && streams.get(main.readUInt16LE(10) & 0x200 ? "1Table" : "0Table");
  if (!main || !table) throw new Error("Not a Word document.");
  if (main.readUInt16LE(10) & 0x100) throw new Error("The document has a password.");

  // The text is in pieces; the piece table, after optional formatting blocks, says where each one is.
  let at = main.readUInt32LE(0x1a2);
  while (table[at] === 1) at += 3 + table.readUInt16LE(at + 1);
  const pieces = table.subarray(at + 5, at + 5 + table.readUInt32LE(at + 1));
  const count = (pieces.length - 4) / 12;
  const mainLength = main.readUInt32LE(0x4c); // after it come footnotes, headers and the like
  let text = "";
  for (let i = 0; i < count; i++) {
    const first = pieces.readUInt32LE(i * 4);
    const chars = Math.min(pieces.readUInt32LE((i + 1) * 4), mainLength) - first;
    if (chars <= 0) break;
    const where = pieces.readUInt32LE((count + 1) * 4 + i * 8 + 2);
    const start = where & 0x3fffffff;
    text += where & 0x40000000 ? latin.decode(main.subarray(start / 2, start / 2 + chars)) : main.toString("utf16le", start, start + chars * 2);
  }
  // A field (a link, a date) is \x13 code \x14 result \x15: keep the result. \x07 ends a table cell.
  /* eslint-disable no-control-regex */
  return cleanText(text.replace(/\x13[^\x13-\x15]*[\x14\x15]/g, "").replace(/\x07/g, "\t"));
  /* eslint-enable no-control-regex */
}

/** Text of a .ppt file, one entry per slide. */
export function pptText(file: Buffer): string[] {
  const streams = compoundStreams(file);
  const stream = streams.get("PowerPoint Document");
  const user = streams.get("Current User");
  if (!stream || !user) throw new Error("Not a PowerPoint file.");

  // Each save adds the changed slides at the end and keeps the old ones. The list of saves, newest first,
  // says where the current version of each part is.
  const parts = new Map<number, number>();
  let documentPart = 0;
  for (let edit = user.readUInt32LE(16); edit; edit = stream.readUInt32LE(edit + 16)) {
    documentPart ||= stream.readUInt32LE(edit + 24);
    const directory = stream.readUInt32LE(edit + 20);
    const end = directory + 8 + stream.readUInt32LE(directory + 4);
    for (let p = directory + 8; p < end; ) {
      const group = stream.readUInt32LE(p);
      const first = group & 0xfffff;
      const count = group >>> 20;
      for (let n = 0; n < count; n++) {
        if (!parts.has(first + n)) parts.set(first + n, stream.readUInt32LE(p + 4 + n * 4));
      }
      p += 4 + count * 4;
    }
    if (stream.readUInt32LE(edit + 16) >= edit) break; // older saves come before; anything else is a broken file
  }

  const slides: string[][] = [];
  /** Calls `visit` for each record from `start`, going into containers unless it returns false. */
  const walk = (start: number, end: number, visit: (type: number, instance: number, from: number, to: number) => boolean | void) => {
    for (let p = start; p + 8 <= end; ) {
      const version = stream.readUInt16LE(p);
      const from = p + 8;
      const to = Math.min(end, from + stream.readUInt32LE(p + 4));
      if (visit(stream.readUInt16LE(p + 2), version >> 4, from, to) !== false && (version & 0xf) === 0xf) walk(from, to, visit);
      p = to;
    }
  };
  const collectText = (into: string[]) => (type: number, _instance: number, from: number, to: number) => {
    if (type === 0x0fa0) into.push(stream.toString("utf16le", from, to));
    else if (type === 0x0fa8) into.push(latin.decode(stream.subarray(from, to)));
  };
  const at = (part: number) => parts.get(part) ?? stream.length;
  const recordEnd = (start: number) => (start + 8 <= stream.length ? start + 8 + stream.readUInt32LE(start + 4) : start);

  // The document has the slides in order with their titles and bullets; each slide has its other text boxes.
  const document = at(documentPart);
  walk(document, recordEnd(document), (type, instance, from, to) => {
    if (type !== 0x0ff0) return true;
    if (instance !== 0) return false; // masters and notes
    walk(from, to, (innerType, innerInstance, innerFrom, innerTo) => {
      if (innerType === 0x03f3) {
        slides.push([]);
        const slide = at(stream.readUInt32LE(innerFrom));
        const boxes: string[] = [];
        walk(slide, recordEnd(slide), collectText(boxes));
        slides[slides.length - 1].push(...boxes);
      } else if (slides.length) collectText(slides[slides.length - 1])(innerType, innerInstance, innerFrom, innerTo);
    });
    return false;
  });
  return slides.map((texts) => cleanText(texts.join("\n")));
}

/** Office's line and page marks as plain ones, without the other control characters. */
function cleanText(text: string): string {
  return text
    .replace(/[\r\v\f]/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0e-\x1f]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
