import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { startBrowserLoginMock } = vi.hoisted(() => ({ startBrowserLoginMock: vi.fn() }));
vi.mock("../../src/auth/sso.js", () => ({
  startBrowserLogin: startBrowserLoginMock,
}));

import { saveToken } from "../../src/auth/secretStore.js";
import {
  callMoodleFunction,
  downloadMoodleFile,
  getCurrentUserId,
  getEnrolledCourses,
  isCurrentCourse,
  resetSession,
  resolveCourseIds,
  uploadDraftFile,
} from "../../src/moodle/client.js";

let storePath: string;
let fetchMock: ReturnType<typeof vi.fn>;

function jsonResponse(body: unknown): Response {
  return { json: async () => body } as Response;
}

function fileResponse(body: string, contentType: string, status = 200): Response {
  return {
    ok: status < 400,
    status,
    headers: new Headers({ "content-type": contentType }),
    json: async () => JSON.parse(body),
    arrayBuffer: async () => new TextEncoder().encode(body).buffer,
  } as Response;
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

const sentParams = (call: number) => (fetchMock.mock.calls[call]?.[1] as RequestInit).body as URLSearchParams;

describe("callMoodleFunction", () => {
  it("uses MOODLE_TOKEN directly without hitting login/token.php", async () => {
    process.env.MOODLE_TOKEN = "env-token";
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));

    const result = await callMoodleFunction("core_webservice_get_site_info");

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sentParams(0).get("wstoken")).toBe("env-token");
    expect((fetchMock.mock.calls[0]?.[0] as URL).search).toBe(""); // URLs end up in server logs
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
    expect(loginUrl.search).toBe("");
    expect(Object.fromEntries(sentParams(0))).toMatchObject({ username: "student", password: "secret" });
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
    expect(sentParams(1).get("wstoken")).toBe("renewed-token");
  });

  it("opens the browser login on first use when nothing is saved", async () => {
    startBrowserLoginMock.mockResolvedValue("browser-token");
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));

    await callMoodleFunction("core_webservice_get_site_info");

    expect(startBrowserLoginMock).toHaveBeenCalledTimes(1);
    expect(sentParams(0).get("wstoken")).toBe("browser-token");
  });

  it("shares one browser login between concurrent calls", async () => {
    startBrowserLoginMock.mockResolvedValue("browser-token");
    fetchMock.mockResolvedValue(jsonResponse({ ok: true }));

    await Promise.all([callMoodleFunction("a"), callMoodleFunction("b"), callMoodleFunction("c")]);

    expect(startBrowserLoginMock).toHaveBeenCalledTimes(1);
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
    expect(fetchMock).toHaveBeenCalledTimes(1); // timeouts are not retried
  });

  it("retries a dropped connection, then succeeds", async () => {
    process.env.MOODLE_TOKEN = "token";
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(jsonResponse({ ok: true }));

    expect(await callMoodleFunction("core_webservice_get_site_info")).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up after repeated dropped connections", async () => {
    process.env.MOODLE_TOKEN = "token";
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));

    await expect(callMoodleFunction("core_webservice_get_site_info")).rejects.toThrow(/fetch failed/);
    expect(fetchMock).toHaveBeenCalledTimes(3);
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

describe("downloadMoodleFile", () => {
  beforeEach(() => {
    process.env.MOODLE_TOKEN = "token";
  });

  it("refuses URLs from another site, so the token never leaks", async () => {
    await expect(downloadMoodleFile("https://evil.example.com/pluginfile.php/1/a.pdf")).rejects.toThrow(/Refusing/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rewrites /pluginfile.php to the webservice endpoint and appends the token", async () => {
    fetchMock.mockResolvedValueOnce(fileResponse("%PDF", "application/pdf"));

    const file = await downloadMoodleFile("https://moodle.example.edu/pluginfile.php/1/a.pdf");

    const url = fetchMock.mock.calls[0]?.[0] as URL;
    expect(url.pathname).toBe("/webservice/pluginfile.php/1/a.pdf");
    expect(url.searchParams.get("token")).toBe("token");
    expect(file.contentType).toBe("application/pdf");
    expect(new TextDecoder().decode(file.bytes)).toBe("%PDF");
  });

  it("keeps URLs that already use the webservice endpoint", async () => {
    fetchMock.mockResolvedValueOnce(fileResponse("x", "text/plain"));

    await downloadMoodleFile("https://moodle.example.edu/webservice/pluginfile.php/1/a.txt?forcedownload=1");

    expect((fetchMock.mock.calls[0]?.[0] as URL).pathname).toBe("/webservice/pluginfile.php/1/a.txt");
  });

  it("logs in again and retries when Moodle says the token is invalid", async () => {
    delete process.env.MOODLE_TOKEN;
    saveToken("stale-token");
    startBrowserLoginMock.mockImplementation(async () => {
      saveToken("renewed-token");
      return "renewed-token";
    });
    fetchMock
      .mockResolvedValueOnce(fileResponse(JSON.stringify({ exception: "x", errorcode: "invalidtoken", message: "bad" }), "application/json"))
      .mockResolvedValueOnce(fileResponse("ok", "text/plain"));

    await downloadMoodleFile("https://moodle.example.edu/webservice/pluginfile.php/1/a.txt");

    expect(startBrowserLoginMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[1]?.[0] as URL).searchParams.get("token")).toBe("renewed-token");
  });

  it("throws on other Moodle errors and HTTP failures", async () => {
    fetchMock
      .mockResolvedValueOnce(fileResponse(JSON.stringify({ exception: "x", errorcode: "nopermission", message: "no" }), "application/json"))
      .mockResolvedValueOnce(fileResponse("", "text/html", 404));

    await expect(downloadMoodleFile("https://moodle.example.edu/pluginfile.php/1/a")).rejects.toThrow(/nopermission/);
    await expect(downloadMoodleFile("https://moodle.example.edu/pluginfile.php/1/a")).rejects.toThrow(/HTTP 404/);
  });

  it("returns a JSON file that is not a Moodle error", async () => {
    fetchMock.mockResolvedValueOnce(fileResponse(JSON.stringify({ a: 1 }), "application/json"));

    const file = await downloadMoodleFile("https://moodle.example.edu/pluginfile.php/1/a.json");

    expect(new TextDecoder().decode(file.bytes)).toBe('{"a":1}');
  });

  it("wraps a download timeout into a clear error message", async () => {
    fetchMock.mockRejectedValueOnce(timeoutError());

    await expect(downloadMoodleFile("https://moodle.example.edu/pluginfile.php/1/a")).rejects.toThrow(/did not send/);
  });
});

describe("isCurrentCourse", () => {
  const now = 1_000_000;
  it("keeps a course that started and has not ended", () => {
    expect(isCurrentCourse({ startdate: now - 10, enddate: now + 10 }, now)).toBe(true);
  });
  it("without an end date, counts a course as current for ~one semester after it starts", () => {
    const day = 86400;
    expect(isCurrentCourse({ startdate: now - 120 * day, enddate: 0 }, now)).toBe(true);
    expect(isCurrentCourse({ startdate: now - 200 * day, enddate: 0 }, now)).toBe(false);
  });
  it("drops ended and future courses", () => {
    expect(isCurrentCourse({ startdate: now - 100, enddate: now - 1 }, now)).toBe(false);
    expect(isCurrentCourse({ startdate: now + 100, enddate: now + 200 }, now)).toBe(false);
  });
});

describe("uploadDraftFile", () => {
  beforeEach(() => {
    process.env.MOODLE_TOKEN = "token";
  });

  it("sends the file in the request body and returns the upload area's id", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([{ itemid: 55, filename: "a.txt" }]));

    expect(await uploadDraftFile("a.txt", new TextEncoder().encode("hi"), "/sub/", 55)).toBe(55);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://moodle.example.edu/webservice/upload.php"); // no token in the URL
    const form = init.body as FormData;
    expect([form.get("token"), form.get("filepath"), form.get("itemid")]).toEqual(["token", "/sub/", "55"]);
    expect(await (form.get("file") as File).text()).toBe("hi");
  });

  it.each([
    ["the site refuses uploads", { error: "Web service file upload must be enabled", errorcode: "x" }, /must be enabled/],
    ["the file is too big for the site", [{ filename: "a.txt", errortype: "fileoversized", error: "Too big" }], /a\.txt: Too big/],
    ["nothing arrived", [], /no file received/],
  ])("says why when %s", async (_name, body, message) => {
    fetchMock.mockResolvedValueOnce(jsonResponse(body));
    await expect(uploadDraftFile("a.txt", new Uint8Array(1))).rejects.toThrow(message);
  });
});

describe("resolveCourseIds", () => {
  const day = 86400;
  const now = Math.floor(Date.now() / 1000);
  const courses = (...list: object[]) =>
    fetchMock.mockResolvedValueOnce(jsonResponse({ userid: 1 })).mockResolvedValueOnce(jsonResponse(list));
  beforeEach(() => {
    process.env.MOODLE_TOKEN = "token";
  });

  it("uses the ids it was given without asking Moodle", async () => {
    expect(await resolveCourseIds([3, 4])).toEqual([3, 4]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to this semester's courses, or to all of them between semesters", async () => {
    courses({ id: 1, startdate: now - 400 * day, enddate: 0 }, { id: 2, startdate: now - 30 * day, enddate: 0 });
    expect(await resolveCourseIds([])).toEqual([2]);
    resetSession();
    courses({ id: 1, startdate: now - 400 * day, enddate: 0 });
    expect(await resolveCourseIds()).toEqual([1]);
  });
});
