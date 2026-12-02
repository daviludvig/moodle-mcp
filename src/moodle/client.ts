import { z } from "zod";
import { getMoodleUrl, getService } from "../env.js";
import { loadToken } from "../auth/secretStore.js";
import { startBrowserLogin } from "../auth/sso.js";
import { buildMoodleParams, type MoodleParams } from "./params.js";

const REQUEST_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;
const UPLOAD_TIMEOUT_MS = 120_000;
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8h — see issue #13

interface MoodleError {
  exception: string;
  errorcode: string;
  message: string;
}

function isMoodleError(body: unknown): body is MoodleError {
  return (
    typeof body === "object" &&
    body !== null &&
    "exception" in body &&
    "errorcode" in body
  );
}

const TOKEN_ERROR_CODES = new Set(["invalidtoken", "accessexception"]);

// Only validates the fields this module actually reads off Moodle's response
// before using them programmatically (e.g. courses[i].id). Tools that just
// forward the raw JSON to Claude don't need a schema here — a shape mismatch
// there isn't a crash, it's still readable output.
const SiteInfoSchema = z.object({ userid: z.number() }).passthrough();
const CourseSchema = z.object({ id: z.number() }).passthrough();
const CoursesSchema = z.array(CourseSchema);

const NETWORK_RETRY_DELAYS_MS = [500, 2000];

// Busy Moodle servers drop connections under parallel load ("fetch failed"),
// and those requests succeed on a second try. Timeouts are not retried.
async function fetchRetrying(url: URL, init: () => RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetch(url, init());
    } catch (err) {
      // undici reports network-level failures as TypeError("fetch failed").
      if (!(err instanceof TypeError) || attempt >= NETWORK_RETRY_DELAYS_MS.length) throw err;
      await new Promise((resolve) => setTimeout(resolve, NETWORK_RETRY_DELAYS_MS[attempt]));
    }
  }
}

// In the body, never the URL: URLs end up in server logs, and recent Moodles refuse passwords there.
async function postForm(path: string, params: Record<string, string>): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchRetrying(new URL(`${getMoodleUrl()}${path}`), () => ({
      method: "POST",
      body: new URLSearchParams(params),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }));
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      throw new Error(
        `Moodle did not respond within ${REQUEST_TIMEOUT_MS / 1000}s — check MOODLE_URL and your connection.`,
        { cause: err }
      );
    }
    throw err;
  }
  return res.json();
}

let cachedToken: string | null = null;
let cachedTokenAt: number | null = null;
let cachedUserId: number | null = null;

function isCachedTokenFresh(): boolean {
  return cachedToken !== null && cachedTokenAt !== null && Date.now() - cachedTokenAt < TOKEN_TTL_MS;
}

function setCachedToken(token: string): void {
  cachedToken = token;
  cachedTokenAt = Date.now();
}

function clearCachedToken(): void {
  cachedToken = null;
  cachedTokenAt = null;
  cachedUserId = null;
}

// Several tools can fire at once on a fresh session; they must share one
// browser login, or each opens a window and the callbacks overwrite each other.
let pendingLogin: Promise<string> | null = null;

function login(): Promise<string> {
  pendingLogin ??= startBrowserLogin().finally(() => {
    pendingLogin = null;
  });
  return pendingLogin;
}

async function fetchToken(): Promise<string> {
  if (isCachedTokenFresh()) return cachedToken as string;

  // Priority: explicit env var override > saved token (secretStore) >
  // direct username/password login (only works on Moodle sites without SSO/CAS).
  if (process.env.MOODLE_TOKEN) {
    setCachedToken(process.env.MOODLE_TOKEN);
    return cachedToken as string;
  }

  const stored = loadToken();
  if (stored) {
    setCachedToken(stored);
    return cachedToken as string;
  }

  const username = process.env.MOODLE_USERNAME;
  const password = process.env.MOODLE_PASSWORD;
  // First run with nothing saved: open the browser login instead of failing.
  if (!username || !password) {
    setCachedToken(await login());
    return cachedToken as string;
  }

  const body = (await postForm("/login/token.php", { username, password, service: getService() })) as {
    error?: string;
    errorcode?: string;
    token?: string;
  };

  if (body.error) {
    throw new Error(
      `Moodle authentication failed (${body.errorcode ?? "error"}): ${body.error}`
    );
  }
  if (!body.token) {
    throw new Error("Moodle did not return an access token.");
  }

  setCachedToken(body.token);
  return cachedToken as string;
}

export async function callMoodleFunction<T = unknown>(
  wsfunction: string,
  params: MoodleParams = {},
  isRetry = false
): Promise<T> {
  const token = await fetchToken();

  const body = await postForm("/webservice/rest/server.php", {
    ...buildMoodleParams(params),
    wstoken: token,
    wsfunction,
    moodlewsrestformat: "json",
    moodlewssettingfilter: "1", // apply the site's text filters, like the app: multi-language names come in one language
  });

  if (isMoodleError(body)) {
    if (!isRetry && TOKEN_ERROR_CODES.has(body.errorcode)) {
      clearCachedToken();
      await login();
      return callMoodleFunction(wsfunction, params, true);
    }
    throw new Error(`Moodle error in ${wsfunction}: ${body.message} (${body.errorcode})`);
  }

  return body as T;
}

/**
 * Uploads a file to the user's private upload area, where nobody else sees it, and returns the area's
 * id: 0 makes a new one. It only becomes part of something when a later call uses that id.
 */
export async function uploadDraftFile(name: string, bytes: Uint8Array, filepath = "/", itemid = 0): Promise<number> {
  const form = new FormData();
  form.set("token", await fetchToken());
  form.set("filepath", filepath);
  form.set("itemid", String(itemid));
  form.set("file", new Blob([new Uint8Array(bytes)]), name);
  const res = await fetch(`${getMoodleUrl()}/webservice/upload.php`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
  });
  const body = (await res.json()) as { error?: string } | Array<{ itemid?: number; error?: string }>;
  const uploaded = Array.isArray(body) ? body[0] : undefined;
  if (!uploaded?.itemid) {
    const reason = uploaded?.error ?? (Array.isArray(body) ? "no file received" : body.error);
    throw new Error(`Moodle refused the upload of ${name}: ${reason}`);
  }
  return uploaded.itemid;
}

export interface MoodleFile {
  bytes: Uint8Array;
  contentType: string;
}

/**
 * Downloads a file URL returned by Moodle (e.g. a course module's fileurl).
 * Only URLs on the configured Moodle site are accepted, since the token is
 * appended to the request.
 */
export async function downloadMoodleFile(fileurl: string, isRetry = false): Promise<MoodleFile> {
  const siteUrl = new URL(getMoodleUrl());
  const url = new URL(fileurl);
  if (url.origin !== siteUrl.origin) {
    throw new Error(`Refusing to download ${url.origin}: only files from ${siteUrl.origin} are allowed.`);
  }
  // Plain /pluginfile.php needs a browser session; the webservice variant takes the token.
  if (!url.pathname.includes("/webservice/pluginfile.php")) {
    url.pathname = url.pathname.replace("/pluginfile.php", "/webservice/pluginfile.php");
  }
  url.searchParams.set("token", await fetchToken());

  let res: Response;
  try {
    res = await fetchRetrying(url, () => ({ signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) }));
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      throw new Error(`Moodle did not send the file within ${DOWNLOAD_TIMEOUT_MS / 1000}s.`, { cause: err });
    }
    throw err;
  }
  const contentType = res.headers.get("content-type") ?? "application/octet-stream";

  // Moodle reports a bad/expired token as a JSON error body instead of the file.
  if (contentType.includes("application/json")) {
    const body: unknown = await res.json();
    if (isMoodleError(body)) {
      if (!isRetry && TOKEN_ERROR_CODES.has(body.errorcode)) {
        clearCachedToken();
        await login();
        return downloadMoodleFile(fileurl, true);
      }
      throw new Error(`Moodle error downloading file: ${body.message} (${body.errorcode})`);
    }
    return { bytes: new TextEncoder().encode(JSON.stringify(body)), contentType };
  }
  if (!res.ok) {
    throw new Error(`Moodle returned HTTP ${res.status} for ${url.pathname}`);
  }
  return { bytes: new Uint8Array(await res.arrayBuffer()), contentType };
}

export async function getCurrentUserId(): Promise<number> {
  if (cachedUserId !== null) return cachedUserId;
  const info = await callMoodleFunction("core_webservice_get_site_info");
  const parsed = SiteInfoSchema.parse(info);
  cachedUserId = parsed.userid;
  return cachedUserId;
}

export async function getEnrolledCourses(): Promise<Array<z.infer<typeof CourseSchema>>> {
  const userid = await getCurrentUserId();
  const courses = await callMoodleFunction("core_enrol_get_users_courses", { userid });
  return CoursesSchema.parse(courses);
}

const SEMESTER_WITHOUT_END_DATE_S = 180 * 24 * 60 * 60;

/**
 * Started and not ended yet. Many sites never set enddate (so Moodle's own
 * "in progress" list keeps every past semester); without one, a course counts
 * as current for about one semester after it starts. Times in Unix seconds.
 */
export function isCurrentCourse(course: { startdate?: number; enddate?: number }, now: number): boolean {
  const start = course.startdate ?? 0;
  if (start > now) return false;
  return course.enddate ? course.enddate > now : now - start < SEMESTER_WITHOUT_END_DATE_S;
}

/** Enrolled courses running right now (all of them if none qualifies), so overviews skip past semesters. */
export async function getCurrentCourses(): Promise<Array<z.infer<typeof CourseSchema>>> {
  const now = Math.floor(Date.now() / 1000);
  const enrolled = await getEnrolledCourses();
  const current = enrolled.filter((c) => isCurrentCourse(c as { startdate?: number; enddate?: number }, now));
  return current.length > 0 ? current : enrolled;
}

/** Clears the in-memory session (token + userid cache). Used by moodle_logout. */
export function resetSession(): void {
  clearCachedToken();
}

/** The courses a tool was asked about, or this semester's. */
export async function resolveCourseIds(courseids?: number[]): Promise<number[]> {
  return courseids?.length ? courseids : (await getCurrentCourses()).map((c) => c.id);
}
