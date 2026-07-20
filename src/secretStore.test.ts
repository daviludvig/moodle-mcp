import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadToken, saveToken } from "./secretStore.js";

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
  it("retorna null quando nao ha token salvo", () => {
    expect(loadToken()).toBeNull();
  });

  it("criptografa e recupera o token corretamente", () => {
    saveToken("token-de-teste-abc123");
    expect(loadToken()).toBe("token-de-teste-abc123");
  });

  it("nao guarda o token em texto puro no arquivo", () => {
    saveToken("token-de-teste-abc123");
    const raw = fs.readFileSync(storePath, "utf-8");
    expect(raw).not.toContain("token-de-teste-abc123");
  });
});
