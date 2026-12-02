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
  it.each([
    ["https://moodle.example.edu", "https://moodle.example.edu"],
    ["https://moodle.example.edu///", "https://moodle.example.edu"],
    ["moodle.example.edu", "https://moodle.example.edu"],
    ["https://moodle.example.edu/login/index.php", "https://moodle.example.edu"],
    ["https://moodle.example.edu/my/", "https://moodle.example.edu"],
    ["https://moodle.example.edu/course/view.php?id=12#section-3", "https://moodle.example.edu"],
    ["https://example.edu/moodle", "https://example.edu/moodle"],
    ["https://example.edu/moodle/my/courses.php", "https://example.edu/moodle"],
    ["https://example.edu/mycampus/", "https://example.edu/mycampus"],
    ["https://moodle.example.edu/?redirect=0", "https://moodle.example.edu"],
    ["http://localhost:8080/moodle/", "http://localhost:8080/moodle"],
  ])("%s", (given, expected) => {
    process.env.MOODLE_URL = given;
    expect(getMoodleUrl()).toBe(expected);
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
