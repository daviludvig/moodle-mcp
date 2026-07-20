import { z } from "zod";
import { getMoodleUrl, getService, requireEnv } from "../env.js";
import { loadToken } from "../auth/secretStore.js";
import { startBrowserLogin } from "../auth/sso.js";
import { buildMoodleParams, type MoodleParams } from "./params.js";

const REQUEST_TIMEOUT_MS = 15_000;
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

async function fetchWithTimeout(url: URL): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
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

async function fetchToken(): Promise<string> {
  if (isCachedTokenFresh()) return cachedToken as string;

  // Priority: explicit env var override > DPAPI-encrypted vault >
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

  const username = requireEnv("MOODLE_USERNAME");
  const password = requireEnv("MOODLE_PASSWORD");

  const url = new URL(`${getMoodleUrl()}/login/token.php`);
  url.searchParams.set("username", username);
  url.searchParams.set("password", password);
  url.searchParams.set("service", getService());

  const body = (await fetchWithTimeout(url)) as { error?: string; errorcode?: string; token?: string };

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

  const url = new URL(`${getMoodleUrl()}/webservice/rest/server.php`);
  url.searchParams.set("wstoken", token);
  url.searchParams.set("wsfunction", wsfunction);
  url.searchParams.set("moodlewsrestformat", "json");
  for (const [key, value] of Object.entries(buildMoodleParams(params))) {
    url.searchParams.set(key, value);
  }

  const body = await fetchWithTimeout(url);

  if (isMoodleError(body)) {
    if (!isRetry && TOKEN_ERROR_CODES.has(body.errorcode)) {
      clearCachedToken();
      await startBrowserLogin();
      return callMoodleFunction(wsfunction, params, true);
    }
    throw new Error(`Moodle error in ${wsfunction}: ${body.message} (${body.errorcode})`);
  }

  return body as T;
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

/** Clears the in-memory session (token + userid cache). Used by moodle_logout. */
export function resetSession(): void {
  clearCachedToken();
}
