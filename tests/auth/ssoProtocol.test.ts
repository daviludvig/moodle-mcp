import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseCallback, validateSignature } from "../../src/auth/ssoProtocol.js";

function md5(value: string): string {
  return crypto.createHash("md5").update(value, "ascii").digest("hex");
}

function buildCallback(scheme: string, signature: string, token: string, privateToken = "") {
  const payload = privateToken ? `${signature}:::${token}:::${privateToken}` : `${signature}:::${token}`;
  const encoded = Buffer.from(payload, "utf-8").toString("base64");
  return `${scheme}://token=${encoded}`;
}

describe("parseCallback", () => {
  it("decodes the base64 payload and splits signature/token/private token", () => {
    const url = buildCallback("moodlemcp", "SIGVALUE", "TOKENVALUE", "PRIVVALUE");
    expect(parseCallback(url, "moodlemcp")).toEqual({
      signature: "SIGVALUE",
      token: "TOKENVALUE",
      privateToken: "PRIVVALUE",
    });
  });

  it("accepts a missing private token", () => {
    const url = buildCallback("moodlemcp", "SIGVALUE", "TOKENVALUE");
    expect(parseCallback(url, "moodlemcp")).toEqual({
      signature: "SIGVALUE",
      token: "TOKENVALUE",
      privateToken: "",
    });
  });

  it("ignores the trailing slash Windows sometimes appends", () => {
    const url = buildCallback("moodlemcp", "SIGVALUE", "TOKENVALUE") + "/";
    expect(parseCallback(url, "moodlemcp")).toEqual({
      signature: "SIGVALUE",
      token: "TOKENVALUE",
      privateToken: "",
    });
  });

  it("rejects a URL that doesn't start with the expected prefix", () => {
    expect(() => parseCallback("otherscheme://token=abc", "moodlemcp")).toThrow();
  });

  it("rejects a decoded payload without a token", () => {
    const encoded = Buffer.from("SIGNATUREONLY", "utf-8").toString("base64");
    expect(() => parseCallback(`moodlemcp://token=${encoded}`, "moodlemcp")).toThrow();
  });
});

describe("validateSignature", () => {
  it("accepts the md5(siteUrl + passport) signature", () => {
    const siteUrl = "https://moodle.example.edu";
    const passport = "123456789";
    const signature = md5(siteUrl + passport);
    expect(validateSignature(signature, siteUrl, passport)).toBe(true);
  });

  it("accepts the http/https variant (fallback used by the official app)", () => {
    const passport = "123456789";
    const httpSignature = md5("http://moodle.example.edu" + passport);
    expect(validateSignature(httpSignature, "https://moodle.example.edu", passport)).toBe(true);
  });

  it("rejects an incorrect signature", () => {
    expect(validateSignature("wrongsignature", "https://moodle.example.edu", "123")).toBe(false);
  });
});
