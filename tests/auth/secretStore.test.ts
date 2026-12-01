import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearToken, getStorePath, loadToken, saveToken } from "../../src/auth/secretStore.js";

let storePath: string;

beforeEach(() => {
  storePath = path.join(os.tmpdir(), `moodle-mcp-test-token-${Date.now()}-${Math.random()}.dat`);
  process.env.MOODLE_MCP_TOKEN_STORE = storePath;
});

afterEach(() => {
  delete process.env.MOODLE_MCP_TOKEN_STORE;
  if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
});

describe.runIf(process.platform === "win32")("secretStore (DPAPI)", () => {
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

  it("returns null (instead of throwing) when the stored file is corrupted", () => {
    fs.mkdirSync(path.dirname(storePath), { recursive: true });
    fs.writeFileSync(storePath, "not a valid DPAPI blob", "utf-8");
    expect(loadToken()).toBeNull();
  });

  it("getStorePath falls back to %APPDATA%/moodle-mcp/token.dat when MOODLE_MCP_TOKEN_STORE is unset", () => {
    // Only checks the computed path string — never touches the filesystem,
    // so it's safe to run without an override even on a machine that has a
    // real saved token at the default location.
    delete process.env.MOODLE_MCP_TOKEN_STORE;
    const result = getStorePath();
    expect(result).toBe(path.join(os.homedir(), "AppData", "Roaming", "moodle-mcp", "token.dat"));
  });
});

describe("secretStore (macOS/Linux owner-only file)", () => {
  const realPlatform = Object.getOwnPropertyDescriptor(process, "platform") as PropertyDescriptor;

  beforeEach(() => {
    Object.defineProperty(process, "platform", { value: "linux" });
  });

  afterEach(() => {
    Object.defineProperty(process, "platform", realPlatform);
    delete process.env.XDG_CONFIG_HOME;
  });

  it("saves, loads and clears the token", () => {
    saveToken("plain-token-xyz");
    expect(loadToken()).toBe("plain-token-xyz");
    clearToken();
    expect(loadToken()).toBeNull();
  });

  it("overwrites an existing token", () => {
    saveToken("first");
    saveToken("second");
    expect(loadToken()).toBe("second");
  });

  it.runIf(realPlatform.value !== "win32")("makes the file readable by its owner only", () => {
    saveToken("plain-token-xyz");
    expect(fs.statSync(storePath).mode & 0o777).toBe(0o600);
  });

  it("defaults to $XDG_CONFIG_HOME/moodle-mcp/token, else ~/.config/moodle-mcp/token", () => {
    delete process.env.MOODLE_MCP_TOKEN_STORE;
    process.env.XDG_CONFIG_HOME = path.join(os.tmpdir(), "xdg");
    expect(getStorePath()).toBe(path.join(os.tmpdir(), "xdg", "moodle-mcp", "token"));
    delete process.env.XDG_CONFIG_HOME;
    expect(getStorePath()).toBe(path.join(os.homedir(), ".config", "moodle-mcp", "token"));
  });
});
