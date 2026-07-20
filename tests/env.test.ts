import { afterEach, describe, expect, it } from "vitest";
import { getMoodleUrl, getService, getUrlScheme, requireEnv } from "../src/env.js";

const KEYS = ["MOODLE_URL", "MOODLE_SERVICE", "MOODLE_MCP_URLSCHEME", "TEST_VAR"];

afterEach(() => {
  for (const key of KEYS) delete process.env[key];
});

describe("requireEnv", () => {
  it("returns the value when set", () => {
    process.env.TEST_VAR = "value";
    expect(requireEnv("TEST_VAR")).toBe("value");
  });

  it("throws when missing", () => {
    expect(() => requireEnv("TEST_VAR")).toThrow();
  });
});

describe("getMoodleUrl", () => {
  it("strips trailing slashes", () => {
    process.env.MOODLE_URL = "https://moodle.example.edu///";
    expect(getMoodleUrl()).toBe("https://moodle.example.edu");
  });
});

describe("getService", () => {
  it("defaults to moodle_mobile_app", () => {
    expect(getService()).toBe("moodle_mobile_app");
  });

  it("respects MOODLE_SERVICE when set", () => {
    process.env.MOODLE_SERVICE = "custom_service";
    expect(getService()).toBe("custom_service");
  });
});

describe("getUrlScheme", () => {
  it("defaults to moodlemcp", () => {
    expect(getUrlScheme()).toBe("moodlemcp");
  });
});
