import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { startBrowserLoginMock } = vi.hoisted(() => ({ startBrowserLoginMock: vi.fn() }));
vi.mock("../../src/auth/sso.js", () => ({
  startBrowserLogin: startBrowserLoginMock,
}));

import { saveToken } from "../../src/auth/secretStore.js";
import { callMoodleFunction, getCurrentUserId, getEnrolledCourses, resetSession } from "../../src/moodle/client.js";

let storePath: string;
let fetchMock: ReturnType<typeof vi.fn>;

function jsonResponse(body: unknown): Response {
  return { json: async () => body } as Response;
}

function timeoutError(): Error {
  return Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
}

beforeEach(() => {
  storePath = path.join(os.tmpdir(), `moodle-mcp-test-client-${Date.now()}-${Math.random()}.dat`);
  process.env.MOODLE_MCP_TOKEN_STORE = storePath;
  process.env.MOODLE_URL = "https://moodle.example.edu";
  delete process.env.MOODLE_TOKEN;
  delete process.env.MOODLE_USERNAME;
  delete process.env.MOODLE_PASSWORD;
  resetSession();
  startBrowserLoginMock.mockReset();

  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of ["MOODLE_MCP_TOKEN_STORE", "MOODLE_URL", "MOODLE_TOKEN", "MOODLE_USERNAME", "MOODLE_PASSWORD"]) {
    delete process.env[key];
  }
  if (fs.existsSync(storePath)) fs.unlinkSync(storePath);
  resetSession();
});

describe("callMoodleFunction", () => {
  it("uses MOODLE_TOKEN directly without hitting login/token.php", async () => {
    process.env.MOODLE_TOKEN = "env-token";
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));

    const result = await callMoodleFunction("core_webservice_get_site_info");

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = fetchMock.mock.calls[0]?.[0] as URL;
    expect(calledUrl.searchParams.get("wstoken")).toBe("env-token");
  });

  it("falls back to username/password login when no token is cached or stored", async () => {
    process.env.MOODLE_USERNAME = "student";
    process.env.MOODLE_PASSWORD = "secret";
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ token: "fresh-token" }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    const result = await callMoodleFunction("core_webservice_get_site_info");

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const loginUrl = fetchMock.mock.calls[0]?.[0] as URL;
    expect(loginUrl.pathname).toContain("login/token.php");
    expect(loginUrl.searchParams.get("username")).toBe("student");
  });

  it("reuses a token fetched via username/password across calls instead of logging in again", async () => {
    process.env.MOODLE_USERNAME = "student";
    process.env.MOODLE_PASSWORD = "secret";
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ token: "fresh-token" }))
      .mockResolvedValueOnce(jsonResponse({ call: 1 }))
      .mockResolvedValueOnce(jsonResponse({ call: 2 }));

    await callMoodleFunction("a");
    await callMoodleFunction("b");

    expect(fetchMock).toHaveBeenCalledTimes(3); // 1 login + 2 function calls, not 2 logins
  });

  it("retries once after an invalidtoken error, via startBrowserLogin", async () => {
    // No MOODLE_TOKEN env var here on purpose: it always wins fetchToken's
    // priority order, which would mask the vault-based retry this test
    // exercises. The stale token comes from the DPAPI-backed store instead,
    // same as real usage.
    saveToken("stale-token");
    startBrowserLoginMock.mockImplementation(async () => {
      saveToken("renewed-token");
      return "renewed-token";
    });
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ exception: "x", errorcode: "invalidtoken", message: "bad" }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    const result = await callMoodleFunction("core_webservice_get_site_info");

    expect(result).toEqual({ ok: true });
    expect(startBrowserLoginMock).toHaveBeenCalledTimes(1);
    const secondCallUrl = fetchMock.mock.calls[1]?.[0] as URL;
    expect(secondCallUrl.searchParams.get("wstoken")).toBe("renewed-token");
  });

  it("throws on a non-token Moodle error without retrying", async () => {
    process.env.MOODLE_TOKEN = "token";
    fetchMock.mockResolvedValueOnce(jsonResponse({ exception: "x", errorcode: "somethingelse", message: "nope" }));

    await expect(callMoodleFunction("core_webservice_get_site_info")).rejects.toThrow(/somethingelse/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(startBrowserLoginMock).not.toHaveBeenCalled();
  });

  it("wraps a fetch timeout into a clear error message", async () => {
    process.env.MOODLE_TOKEN = "token";
    fetchMock.mockRejectedValueOnce(timeoutError());

    await expect(callMoodleFunction("core_webservice_get_site_info")).rejects.toThrow(/did not respond within/);
  });
});

describe("getCurrentUserId", () => {
  it("returns the validated userid", async () => {
    process.env.MOODLE_TOKEN = "token";
    fetchMock.mockResolvedValueOnce(jsonResponse({ userid: 43479 }));

    expect(await getCurrentUserId()).toBe(43479);
  });

  it("throws if Moodle's response is missing userid", async () => {
    process.env.MOODLE_TOKEN = "token";
    fetchMock.mockResolvedValueOnce(jsonResponse({ notWhatWeExpect: true }));

    await expect(getCurrentUserId()).rejects.toThrow();
  });
});

describe("getEnrolledCourses", () => {
  it("returns the validated course list", async () => {
    process.env.MOODLE_TOKEN = "token";
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ userid: 1 }))
      .mockResolvedValueOnce(jsonResponse([{ id: 10, fullname: "Course A" }]));

    const courses = await getEnrolledCourses();
    expect(courses).toEqual([{ id: 10, fullname: "Course A" }]);
  });

  it("throws if a course is missing an id", async () => {
    process.env.MOODLE_TOKEN = "token";
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ userid: 1 }))
      .mockResolvedValueOnce(jsonResponse([{ fullname: "No id here" }]));

    await expect(getEnrolledCourses()).rejects.toThrow();
  });
});
