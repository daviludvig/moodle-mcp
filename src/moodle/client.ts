import { z } from "zod";
import { getMoodleUrl, getService, requireEnv } from "../env.js";
import { loadToken } from "../auth/secretStore.js";
import { startBrowserLogin } from "../auth/sso.js";

const REQUEST_TIMEOUT_MS = 15_000;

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
let cachedUserId: number | null = null;

async function fetchToken(): Promise<string> {
  if (cachedToken) return cachedToken;

  // Priority: explicit env var override > DPAPI-encrypted vault >
  // direct username/password login (only works on Moodle sites without SSO/CAS).
  if (process.env.MOODLE_TOKEN) {
    cachedToken = process.env.MOODLE_TOKEN;
    return cachedToken;
  }

  const stored = loadToken();
  if (stored) {
    cachedToken = stored;
    return cachedToken;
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

  cachedToken = body.token;
  return cachedToken;
}

export async function callMoodleFunction<T = unknown>(
  wsfunction: string,
  params: Record<string, string | number | boolean | undefined> = {},
  isRetry = false
): Promise<T> {
  const token = await fetchToken();

  const url = new URL(`${getMoodleUrl()}/webservice/rest/server.php`);
  url.searchParams.set("wstoken", token);
  url.searchParams.set("wsfunction", wsfunction);
  url.searchParams.set("moodlewsrestformat", "json");
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  const body = await fetchWithTimeout(url);

  if (isMoodleError(body)) {
    if (!isRetry && TOKEN_ERROR_CODES.has(body.errorcode)) {
      cachedToken = null;
      cachedUserId = null;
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
  cachedToken = null;
  cachedUserId = null;
}
