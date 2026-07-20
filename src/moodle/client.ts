import { getMoodleUrl, getService, requireEnv } from "../env.js";
import { loadToken } from "../auth/secretStore.js";
import { startBrowserLogin } from "../auth/sso.js";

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

  const res = await fetch(url, { method: "POST" });
  const body = await res.json();

  if (body.error) {
    throw new Error(
      `Moodle authentication failed (${body.errorcode ?? "error"}): ${body.error}`
    );
  }
  if (!body.token) {
    throw new Error("Moodle did not return an access token.");
  }

  cachedToken = body.token as string;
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

  const res = await fetch(url, { method: "POST" });
  const body = await res.json();

  if (isMoodleError(body)) {
    if (!isRetry && TOKEN_ERROR_CODES.has(body.errorcode)) {
      cachedToken = null;
      await startBrowserLogin();
      return callMoodleFunction(wsfunction, params, true);
    }
    throw new Error(`Moodle error in ${wsfunction}: ${body.message} (${body.errorcode})`);
  }

  return body as T;
}

export async function getCurrentUserId(): Promise<number> {
  if (cachedUserId !== null) return cachedUserId;
  const info = await callMoodleFunction<{ userid: number }>("core_webservice_get_site_info");
  cachedUserId = info.userid;
  return cachedUserId;
}
