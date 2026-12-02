// HTML's names for characters 160 to 255, in order, then the other common ones.
const LATIN_1 =
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para " +
  "middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave " +
  "Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc " +
  "Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc " +
  "iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";
const ENTITIES: Record<string, string> = {
  ...Object.fromEntries(LATIN_1.split(" ").map((name, i) => [name, String.fromCharCode(160 + i)])),
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", shy: "", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’",
  ldquo: "“", rdquo: "”", sbquo: "‚", bdquo: "„", hellip: "…", bull: "•", euro: "€", le: "≤", ge: "≥", ne: "≠",
  rarr: "→", larr: "←", oelig: "œ", OElig: "Œ", scaron: "š", Scaron: "Š",
};

const LINK = /<a\b[^>]*?\bhref=["'](https?:[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
const EMBED = /<(?:iframe|embed)\b[^>]*?\bsrc=["'](https?:[^"']+)["'][^>]*>/gi;

/** The Google Drive, Docs and YouTube addresses in a text: material teachers put in descriptions instead of files. */
export function linkedMaterial(html: string): string[] {
  const addresses = [...html.matchAll(LINK), ...html.matchAll(EMBED)].map((m) => m[1].replace(/&amp;/g, "&"));
  return [...new Set(addresses)].filter((u) => /^https?:\/\/((docs|drive)\.google\.com|((www|m)\.)?youtube(-nocookie)?\.com|youtu\.be)\//.test(u));
}

/** Readable plain text from Moodle's HTML fields (page content, labels, forum posts, intros). */
export function htmlToText(html: string, { links = false } = {}): string {
  const source = links
    ? html
        .replace(LINK, (_m, url: string, label: string) => (label.replace(/<[^>]+>/g, "").trim() === url ? url : `${label} (${url})`))
        .replace(EMBED, (_m, url: string) => ` (embedded: ${url}) `)
    : html;
  return source
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<\/(p|div|h[1-6]|tr|table|ul|ol|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x?[0-9a-f]+|[a-z]+\d*);/gi, (match, code: string) => {
      if (code[0] !== "#") return ENTITIES[code] ?? ENTITIES[code.toLowerCase()] ?? match;
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    })
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Makes a string usable as a Windows file or folder name. */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/[. ]+$/, "").trim();
  return cleaned || "file";
}
