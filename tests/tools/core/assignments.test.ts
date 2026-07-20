import { describe, expect, it } from "vitest";
import { isPendingSubmission } from "../../../src/tools/core/assignments.js";

describe("isPendingSubmission", () => {
  const now = 1_700_000_000;

  it("is pending when status is new and due date is in the future", () => {
    expect(isPendingSubmission("new", now + 1000, now)).toBe(true);
  });

  it("is pending when status is draft and due date is in the future", () => {
    expect(isPendingSubmission("draft", now + 1000, now)).toBe(true);
  });

  it("is pending when there is no due date at all (duedate = 0)", () => {
    expect(isPendingSubmission("new", 0, now)).toBe(true);
  });

  it("is not pending once submitted", () => {
    expect(isPendingSubmission("submitted", now + 1000, now)).toBe(false);
  });

  it("is not pending when the due date has already passed", () => {
    expect(isPendingSubmission("new", now - 1000, now)).toBe(false);
  });
});
