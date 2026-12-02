import { expect, it } from "vitest";
import { json } from "../../src/tools/result.js";

const text = (value: unknown, max?: number) => JSON.parse(json(value, max).content[0].text);

it("drops embedded pictures and keeps everything else", () => {
  expect(text({ id: 1, courseimage: "data:image/svg+xml;base64,AAAA", name: "Cálculo", due: null })).toEqual({ id: 1, name: "Cálculo", due: null });
});

it("shortens long texts in lists, as plain text, and leaves short ones alone", () => {
  expect(text({ intro: `<p>${"a".repeat(50)}</p>`, name: "<b>x</b>" }, 20)).toEqual({ intro: `${"a".repeat(20)}...`, name: "<b>x</b>" });
  expect(text({ intro: "<p>".repeat(20) + "short" }, 20)).toEqual({ intro: "short" });
});
