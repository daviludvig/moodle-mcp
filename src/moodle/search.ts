// Text search that works in any language. It knows about writing systems (which ones put spaces
// between words, what an accent is), never about the words of a language.

// Letters with no accent-free decomposition in Unicode, in the form people type without them.
const PLAIN: Record<string, string> = { ß: "ss", æ: "ae", œ: "oe", ø: "o", ł: "l", đ: "d", ð: "d", þ: "th", ħ: "h", ı: "i", ς: "σ" };

/**
 * One form for what reads the same: case, accents, PDF ligatures ("ﬁnal"), full-width letters,
 * invisible characters, and words hyphenated across lines.
 */
export function normalizeForSearch(text: string): string {
  return (
    text
      .normalize("NFKD")
      .toLowerCase()
      // Accents and vowel points are optional in these scripts; in others (Hindi, Thai) marks are letters.
      .replace(/([\p{sc=Latin}\p{sc=Greek}\p{sc=Cyrillic}\p{sc=Arabic}\p{sc=Hebrew}])\p{M}+/gu, "$1")
      .replace(/[\p{Cf}ـ]/gu, "")
      .replace(/[ßæœøłđðþħıς]/g, (c) => PLAIN[c])
      .replace(/(\p{L})-\s*\n\s*(?=\p{Ll})/gu, "$1")
      .replace(/\s+/g, " ")
      .normalize("NFC")
  );
}

// Scripts whose words are separated by spaces and begin with the part people search for. Elsewhere words
// run together (Chinese, Japanese, Thai) or begin with glued articles (Arabic, Hebrew).
const SPACED = "\\p{sc=Latin}\\p{sc=Greek}\\p{sc=Cyrillic}\\p{sc=Armenian}\\p{sc=Georgian}";
const STARTS_SPACED = new RegExp(`^[${SPACED}]`, "u");
const MIN_LENGTH_ANYWHERE = 4;

function wordPattern(word: string, anywhere: boolean): RegExp {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (/^\p{N}/u.test(word)) return new RegExp(`(?<!\\p{N})${escaped}`, "u");
  const fromWordStart = STARTS_SPACED.test(word) && !(anywhere && word.length >= MIN_LENGTH_ANYWHERE);
  return new RegExp(fromWordStart ? `(?<![${SPACED}\\p{N}])${escaped}` : escaped, "u");
}

export interface Alternative {
  words: RegExp[];
  /** The words together, as typed; absent for a single word. */
  phrase?: RegExp;
}

/**
 * "média final | final grade" → its alternatives (synonyms, other languages), each with words that must
 * all appear. A word matches from where a word of the text starts ("prova" finds "provas", "media"
 * doesn't find "multimedia"), or, with `anywhere`, also inside longer words ("Prüfung" in "Abschlussprüfung").
 */
export function parseQuery(query: string, anywhere = false): Alternative[] {
  return normalizeForSearch(query)
    .split("|")
    .map((alternative) => alternative.split(" ").filter(Boolean))
    .filter((words) => words.length > 0)
    .map((words) => ({
      words: words.map((w) => wordPattern(w, anywhere)),
      phrase: words.length > 1 ? wordPattern(words.join(" "), anywhere) : undefined,
    }));
}

export interface Match {
  /** What to show an excerpt around. */
  pattern: RegExp;
  /** The words appear together, as typed. */
  exact: boolean;
}

/** Whether a text has every word of an alternative, preferring one whose words appear together. */
export function findMatch(text: string, alternatives: Alternative[], normalized = normalizeForSearch(text)): Match | undefined {
  const exact = alternatives.find((a) => a.phrase?.test(normalized));
  if (exact?.phrase) return { pattern: exact.phrase, exact: true };
  const scattered = alternatives.find((a) => a.words.every((w) => w.test(normalized)));
  return scattered && { pattern: scattered.words[0], exact: false };
}

const WINDOW = 160;

/** ~200 characters of `text` around the first place `pattern` matches. */
export function excerptAround(text: string, pattern: RegExp): string {
  // Normalizing changes lengths, so the place is found in the text itself, by halving it.
  let start = 0;
  let end = text.length;
  while (end - start > WINDOW) {
    const middle = Math.floor((start + end) / 2);
    if (pattern.test(normalizeForSearch(text.slice(start, middle + 40)))) end = middle + 40;
    else if (pattern.test(normalizeForSearch(text.slice(middle - 40, end)))) start = middle - 40;
    else break;
  }
  const from = Math.max(0, start - 40);
  const to = Math.min(text.length, from + WINDOW + 80);
  return `${from > 0 ? "..." : ""}${text.slice(from, to).replace(/\s+/g, " ").trim()}${to < text.length ? "..." : ""}`;
}
