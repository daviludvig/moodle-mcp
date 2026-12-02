import { htmlToText } from "../moodle/text.js";

/** For tools that change nothing, so AI apps don't need to ask before each call. */
export const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

/** How much of each description a list keeps; moodle_read_activity has the whole text. */
export const LIST_TEXT = 300;

/** Only these fields of an object: Moodle sends dozens of settings with every item. */
export function pick(item: object, fields: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(item).filter(([key]) => fields.includes(key)));
}

/**
 * A tool's answer as JSON, without the pictures Moodle embeds as base64 (a course list was 95% that).
 * With `maxText`, longer texts are cut and turned from HTML into plain text.
 */
export function json(value: unknown, maxText = Infinity) {
  const text = JSON.stringify(value, (_key, v: unknown) => {
    if (typeof v !== "string") return v;
    if (v.startsWith("data:")) return undefined;
    if (v.length <= maxText) return v;
    const plain = htmlToText(v);
    return plain.length > maxText ? `${plain.slice(0, maxText)}...` : plain;
  });
  return { content: [{ type: "text" as const, text }] };
}
