import { describe, expect, it } from "vitest";
import { compoundStreams, docText, pptText } from "../../src/moodle/oldOffice.js";

const SECTOR = 512;
const MINI = 64;
const END = 0xfffffffe;
const u16 = (...n: number[]) => Buffer.from(Uint16Array.from(n).buffer);
const u32 = (...n: number[]) => Buffer.from(Uint32Array.from(n).buffer);
const pad = (b: Buffer, size: number) => Buffer.concat([b, Buffer.alloc((size - (b.length % size)) % size)]);

/** A compound file with these streams; the ones under 4096 bytes go in the mini stream, as Office does. */
function compoundFile(streams: Record<string, Buffer>): Buffer {
  const sectors: Buffer[] = [Buffer.alloc(SECTOR)]; // sector 0: the table of chains
  const chains = new Map<number, number>();
  const add = (data: Buffer) => {
    const padded = pad(data, SECTOR);
    const start = sectors.length;
    for (let i = 0; i < padded.length; i += SECTOR) {
      chains.set(sectors.length, i + SECTOR < padded.length ? sectors.length + 1 : END);
      sectors.push(padded.subarray(i, i + SECTOR));
    }
    return start;
  };
  let mini = Buffer.alloc(0);
  const miniChains: number[] = [];
  const entries = Object.entries(streams).map(([name, data]) => {
    if (data.length >= 4096) return { name, type: 2, start: add(data), size: data.length };
    const start = mini.length / MINI;
    mini = Buffer.concat([mini, pad(data, MINI)]);
    while (miniChains.length < mini.length / MINI) miniChains.push(miniChains.length + 1);
    miniChains[miniChains.length - 1] = END;
    return { name, type: 2, start, size: data.length };
  });
  const rootStart = mini.length ? add(mini) : END;
  const miniTable = miniChains.length ? add(u32(...miniChains)) : END;
  const directory = add(
    Buffer.concat(
      [{ name: "Root Entry", type: 5, start: rootStart, size: mini.length }, ...entries].map((e) => {
        const b = Buffer.alloc(128);
        b.write(e.name, "utf16le");
        b.writeUInt16LE(e.name.length * 2 + 2, 64);
        b[66] = e.type;
        b.writeUInt32LE(e.start, 116);
        b.writeUInt32LE(e.size, 120);
        return b;
      })
    )
  );
  chains.set(0, 0xfffffffd);
  for (let i = 0; i < SECTOR / 4; i++) sectors[0].writeUInt32LE(chains.get(i) ?? 0xffffffff, i * 4);
  const header = Buffer.alloc(SECTOR, 0xff);
  Buffer.from("d0cf11e0a1b11ae1", "hex").copy(header);
  header.writeUInt16LE(9, 30);
  header.writeUInt16LE(6, 32);
  header.writeUInt32LE(directory, 48);
  header.writeUInt32LE(4096, 56);
  header.writeUInt32LE(miniTable, 60);
  header.writeUInt32LE(END, 68);
  header.writeUInt32LE(0, 76);
  return Buffer.concat([header, ...sectors]);
}

describe("compoundStreams", () => {
  it("reads big and small streams", () => {
    const big = Buffer.alloc(5000, "big ");
    const streams = compoundStreams(compoundFile({ Big: big, Small: Buffer.from("small one"), Other: Buffer.alloc(100, "x") }));
    expect(streams.get("Big")?.equals(big)).toBe(true);
    expect(streams.get("Small")?.toString()).toBe("small one");
    expect(streams.get("Other")?.length).toBe(100);
  });

  it("rejects another kind of file", () => {
    expect(() => compoundStreams(Buffer.alloc(600))).toThrow("Not an old Office file");
  });
});

describe("docText", () => {
  const doc = (flags = 0x200) => {
    const unicode = "Média final\rПривет\r";
    const western = "See \x13 HYPERLINK \"x\" \x14the site\x15 caf\xe9\r";
    const footnote = "a footnote";
    const main = Buffer.alloc(4096);
    main.writeUInt16LE(flags, 10);
    main.writeUInt32LE(unicode.length + western.length, 0x4c);
    main.write(unicode, 1024, "utf16le");
    main.write(western + footnote, 2048, "latin1");
    const cps = [0, unicode.length, unicode.length + western.length + footnote.length];
    const piece = (where: number) => Buffer.concat([u16(0), u32(where), u16(0)]);
    const pieces = Buffer.concat([u32(...cps), piece(1024), piece((2048 * 2) | 0x40000000)]);
    const formatting = Buffer.concat([Buffer.from([1]), u16(3), Buffer.from("abc")]);
    main.writeUInt32LE(16, 0x1a2);
    const table = Buffer.concat([Buffer.alloc(16), formatting, Buffer.from([2]), u32(pieces.length), pieces]);
    return compoundFile({ WordDocument: main, "1Table": table });
  };

  it("joins the pieces, in both encodings, without field codes or footnotes", () => {
    expect(docText(doc())).toBe("Média final\nПривет\nSee the site café");
  });

  it("says when there is a password", () => {
    expect(() => docText(doc(0x300))).toThrow("password");
  });
});

describe("pptText", () => {
  const record = (type: number, data: Buffer, container = false, instance = 0) =>
    Buffer.concat([u16((instance << 4) | (container ? 0xf : 0), type), u32(data.length), data]);
  const text = (s: string) => record(0x0fa0, Buffer.from(s, "utf16le"));
  const slide = (...boxes: string[]) => record(0x03ee, Buffer.concat(boxes.map((b) => record(0xf00d, text(b), true))), true);

  it("reads the current slides in order, not the versions kept from older saves", () => {
    const parts: Buffer[] = [Buffer.alloc(16)];
    const put = (b: Buffer) => {
      const at = Buffer.concat(parts).length;
      parts.push(b);
      return at;
    };
    const persist = (ref: number) => record(0x03f3, u32(ref, 0, 0, 0, 0));
    const document = (...titles: string[]) =>
      record(
        0x03e8,
        Buffer.concat([
          record(0x0ff0, text("master text"), true, 1),
          record(0x0ff0, Buffer.concat(titles.flatMap((t, i) => [persist(2 + i), text(t)])), true, 0),
        ]),
        true
      );
    const save = (previous: number, objects: Array<[number, number]>) => {
      const directory = put(record(0x1772, Buffer.concat(objects.map(([id, at]) => u32(((1 << 20) | id) >>> 0, at)))));
      return put(record(0x0ff5, u32(0, 0, previous, directory, 1, 0, 0)));
    };
    const first = save(0, [[1, put(document("Old title"))], [2, put(slide("old box"))]]);
    const second = save(first, [[1, put(document("Title 1", "Título 2"))], [2, put(slide("new box\rsecond line"))], [3, put(slide())]]);
    const file = compoundFile({ "PowerPoint Document": Buffer.concat(parts), "Current User": record(0x0ff6, Buffer.concat([u32(20, 0xe391c05f), u32(second)])) });
    expect(pptText(file)).toEqual(["new box\nsecond line\nTitle 1", "Título 2"]);
  });
});
