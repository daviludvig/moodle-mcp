import { describe, expect, it, vi } from "vitest";
import { cached } from "../../src/moodle/cache.js";

describe("cached", () => {
  it("computes a key once and reads it back afterwards", async () => {
    const key = `test|${Date.now()}|${Math.random()}`;
    const compute = vi.fn(async () => ["page 1", "page 2"]);
    expect(await cached(key, compute)).toEqual(["page 1", "page 2"]);
    expect(await cached(key, compute)).toEqual(["page 1", "page 2"]);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("doesn't cache a failure", async () => {
    const key = `test|${Date.now()}|${Math.random()}`;
    await expect(cached(key, async () => Promise.reject(new Error("offline")))).rejects.toThrow("offline");
    expect(await cached(key, async () => "ok")).toBe("ok");
  });
});
