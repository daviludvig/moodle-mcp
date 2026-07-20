import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearToken, loadToken, saveToken } from "../../src/auth/secretStore.js";

let storePath: string;

beforeEach(() => {
  storePath = path.join(os.tmpdir(), `moodle-mcp-test-token-${Date.now()}-${Math.random()}.dat`);
  process.env.MOODLE_MCP_TOKEN_STORE = storePath;
});

afterEach(() => {
  delete process.env.MOODLE_MCP_TOKEN_STORE;
  if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
});

describe("secretStore (DPAPI)", () => {
  it("returns null when no token is saved", () => {
    expect(loadToken()).toBeNull();
  });

  it("encrypts and retrieves the token correctly", () => {
    saveToken("test-token-abc123");
    expect(loadToken()).toBe("test-token-abc123");
  });

  it("does not store the token as plaintext in the file", () => {
    saveToken("test-token-abc123");
    const raw = fs.readFileSync(storePath, "utf-8");
    expect(raw).not.toContain("test-token-abc123");
  });

  it("clearToken removes the stored file", () => {
    saveToken("test-token-abc123");
    expect(fs.existsSync(storePath)).toBe(true);
    clearToken();
    expect(fs.existsSync(storePath)).toBe(false);
    expect(loadToken()).toBeNull();
  });

  it("clearToken is a no-op when nothing is saved", () => {
    expect(() => clearToken()).not.toThrow();
  });
});
