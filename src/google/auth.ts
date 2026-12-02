import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { getGoogleStorePath, loadToken, saveToken } from "../auth/secretStore.js";
import { openInBrowser } from "../auth/sso.js";

// This app's OAuth client (type "Desktop app"), the same for every user: it identifies the app, not
// a person. Google documents that a desktop client's secret can't be kept secret; what protects the
// login is PKCE plus the user's consent. See CONTRIBUTING.md, "Google Calendar".
const CLIENT_ID = "";
const CLIENT_SECRET = "";

// Only calendars this app creates: it can't see the user's other calendars or events.
const SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const LOGIN_TIMEOUT_MS = 3 * 60 * 1000;
const FETCH_TIMEOUT_MS = 20_000;

export function getGoogleClient(): { id: string; secret: string } | null {
  const id = process.env.GOOGLE_CLIENT_ID || CLIENT_ID;
  return id ? { id, secret: process.env.GOOGLE_CLIENT_SECRET || CLIENT_SECRET } : null;
}

export interface GoogleLogin {
  refreshToken?: string;
  calendarId?: string;
}

export function loadGoogleLogin(): GoogleLogin {
  try {
    return JSON.parse(loadToken(getGoogleStorePath()) ?? "{}") as GoogleLogin;
  } catch {
    return {};
  }
}

export function updateGoogleLogin(change: GoogleLogin): void {
  saveToken(JSON.stringify({ ...loadGoogleLogin(), ...change }), getGoogleStorePath());
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

async function requestToken(params: Record<string, string>): Promise<TokenResponse> {
  const client = getGoogleClient();
  if (!client) throw new Error("This copy of moodle-mcp has no Google OAuth client configured.");
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({ client_id: client.id, client_secret: client.secret, ...params }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  return (await res.json()) as TokenResponse;
}

/** Waits for Google to send the browser back to 127.0.0.1 with a code for this login (`state`). */
function receiveCode(server: http.Server, state: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for the Google login (3 minutes).")), LOGIN_TIMEOUT_MS);
    server.on("request", (req, res) => {
      const query = new URL(req.url ?? "/", "http://127.0.0.1").searchParams;
      // Anything else on this machine can reach the port: only this login's answer counts.
      if (query.get("state") !== state) {
        res.writeHead(404).end();
        return;
      }
      clearTimeout(timer);
      const code = query.get("code");
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", Connection: "close" });
      res.end(code ? "Google Calendar connected. You can close this tab." : "Google Calendar was not connected.");
      if (code) resolve(code);
      else reject(new Error(`Google login was not completed: ${query.get("error") ?? "no code returned"}.`));
    });
  });
}

async function browserLogin(): Promise<TokenResponse> {
  const client = getGoogleClient();
  if (!client) throw new Error("This copy of moodle-mcp has no Google OAuth client configured.");
  const state = randomBytes(16).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const server = http.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const url = `${AUTH_URL}?${new URLSearchParams({
      client_id: client.id,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: SCOPE,
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      access_type: "offline",
      prompt: "consent", // without it, Google sends no refresh token on a repeated login
    })}`;
    const received = receiveCode(server, state);
    console.error("[moodle-mcp] Opening browser to connect Google Calendar.");
    openInBrowser(url);
    const token = await requestToken({
      grant_type: "authorization_code",
      code: await received,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    });
    if (!token.access_token || !token.refresh_token) {
      throw new Error(`Google refused the login: ${token.error_description ?? token.error ?? "no token returned"}.`);
    }
    if (!token.scope?.split(" ").includes(SCOPE)) throw new Error("The calendar permission was not granted. Try again and allow it.");
    updateGoogleLogin({ refreshToken: token.refresh_token });
    return token;
  } finally {
    server.close();
  }
}

let pending: Promise<string> | null = null;
let current: { token: string; expiresAt: number } | null = null;

async function fetchAccessToken(): Promise<string> {
  if (current && Date.now() < current.expiresAt) return current.token;
  const { refreshToken } = loadGoogleLogin();
  let token = refreshToken ? await requestToken({ grant_type: "refresh_token", refresh_token: refreshToken }) : null;
  // invalid_grant: the user revoked the access, or it expired. Anything else is not fixed by a new login.
  if (token?.error && token.error !== "invalid_grant") {
    throw new Error(`Google refused the saved login: ${token.error_description ?? token.error}.`);
  }
  if (!token?.access_token) token = await browserLogin();
  current = { token: token.access_token as string, expiresAt: Date.now() + ((token.expires_in ?? 3600) - 60) * 1000 };
  return current.token;
}

/** A Google access token; opens the browser login the first time or when access was revoked. */
export function googleAccessToken(): Promise<string> {
  // Simultaneous calls share one login, as in moodle/client.ts.
  pending ??= fetchAccessToken().finally(() => {
    pending = null;
  });
  return pending;
}

/** Forgets the in-memory access token, so the next call asks Google for a new one. */
export function resetGoogleSession(): void {
  current = null;
}
