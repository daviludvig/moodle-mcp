import crypto from "node:crypto";

// Pure functions implementing Moodle's SSO callback protocol (parsing +
// signature validation). Kept separate from sso.ts's OS integration
// (registry, browser, VBScript) so this file can carry a meaningful
// coverage threshold — the rest of sso.ts structurally can't.

function md5(value: string): string {
  return crypto.createHash("md5").update(value, "ascii").digest("hex");
}

export function parseCallback(rawUrl: string, scheme: string): { signature: string; token: string; privateToken: string } {
  const prefix = `${scheme}://token=`;
  if (!rawUrl.startsWith(prefix)) {
    throw new Error(`Unexpected callback URL: ${rawUrl}`);
  }
  // Windows sometimes appends a trailing "/" to the custom protocol URI.
  const encoded = rawUrl.slice(prefix.length).replace(/\/$/, "");
  // Moodle sends the "signature:::token:::private_token" payload base64-encoded
  // (see admin/tool/mobile/launch.php: $apptoken = base64_encode($apptoken)).
  const decoded = Buffer.from(encoded, "base64").toString("utf-8");
  const [signature, token, privateToken] = decoded.split(":::");
  if (!signature || !token) {
    throw new Error("Callback URL does not contain a valid token.");
  }
  return { signature, token, privateToken: privateToken ?? "" };
}

export function validateSignature(signature: string, siteUrl: string, passport: string): boolean {
  if (md5(siteUrl + passport) === signature) return true;
  const swapped = siteUrl.includes("https://")
    ? siteUrl.replace("https://", "http://")
    : siteUrl.replace("http://", "https://");
  return md5(swapped + passport) === signature;
}
