import { openInBrowser } from "../auth/sso.js";
import { downloadsFolder, waitForDownload } from "./downloads.js";
import { htmlToText } from "../moodle/text.js";

// Files on Google Drive and Docs, with nothing to register, ask for or store. What anyone with the link
// can open is downloaded directly. For the rest, the user's own browser downloads it, logged in as
// them, and it is read from their Downloads folder.

export interface GoogleLink {
  kind: "file" | "document" | "spreadsheets" | "presentation" | "published" | "folder";
  id: string;
  /** Where Google gives the contents, in a format we can read. */
  download: string;
}

/** The file a Google Drive or Docs address points to, or undefined if it isn't one. */
export function parseGoogleLink(address: string): GoogleLink | undefined {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return undefined;
  }
  if (!/^https?:$/.test(url.protocol) || !["docs.google.com", "drive.google.com"].includes(url.hostname)) return undefined;

  const published = /\/(document|spreadsheets|presentation)\/d\/e\/([\w-]+)/.exec(url.pathname);
  if (published) {
    const [, app, id] = published;
    const format = app === "spreadsheets" ? "?output=csv" : "";
    return { kind: "published", id, download: `https://docs.google.com/${app}/d/e/${id}/pub${format}` };
  }
  const editor = /\/(document|spreadsheets|presentation)\/d\/([\w-]+)/.exec(url.pathname);
  if (editor) {
    const kind = editor[1] as "document" | "spreadsheets" | "presentation";
    const id = editor[2];
    const sheet = /gid=(\d+)/.exec(url.search + url.hash)?.[1];
    const path = {
      document: "export?format=docx",
      spreadsheets: `export?format=csv${sheet ? `&gid=${sheet}` : ""}`,
      presentation: "export/pptx",
    }[kind];
    return { kind, id, download: `https://docs.google.com/${kind}/d/${id}/${path}` };
  }
  const folder = /\/folders\/([\w-]+)/.exec(url.pathname)?.[1];
  if (folder) return { kind: "folder", id: folder, download: `https://drive.google.com/embeddedfolderview?id=${folder}#list` };
  const id = /\/file\/(?:u\/\d+\/)?d\/([\w-]+)/.exec(url.pathname)?.[1] ?? url.searchParams.get("id");
  if (!id || !/^[\w-]+$/.test(id)) return undefined;
  const key = url.searchParams.get("resourcekey"); // older shared files need it
  const query = new URLSearchParams({ id, export: "download", confirm: "t", ...(key ? { resourcekey: key } : {}) });
  return { kind: "file", id, download: `https://drive.usercontent.google.com/download?${query}` };
}

export interface GoogleFile {
  name: string;
  contentType: string;
  bytes: Uint8Array;
  /** Where the user's browser saved it, when it had to be downloaded as them. */
  savedAt?: string;
}

const MAX_BYTES = 100 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 45_000;

/** The name a download comes with, also when it has accents or another alphabet. */
export function downloadName(disposition: string | null): string | undefined {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? "")?.[1];
  if (encoded) return decodeURIComponent(encoded);
  return /filename="([^"]+)"/i.exec(disposition ?? "")?.[1];
}

/** The file if anyone with the link can open it, or undefined if Google wants to know who is asking. */
async function fetchShared(link: GoogleLink): Promise<GoogleFile | undefined> {
  const res = await fetch(link.download, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  const contentType = res.headers.get("content-type") ?? "application/octet-stream";
  const name = downloadName(res.headers.get("content-disposition"));
  const size = Number(res.headers.get("content-length") ?? 0);
  const asWebPage = link.kind === "published" || link.kind === "folder";
  const stop = async () => void (await res.body?.cancel());
  if (res.status === 404 || res.status === 410) {
    await stop();
    throw new Error("Google says this file doesn't exist. It may have been deleted.");
  }
  // A page instead of a file is a login, a "request access" or a "too many requests" page.
  if (!res.ok || new URL(res.url || link.download).hostname === "accounts.google.com" || (!asWebPage && contentType.includes("text/html"))) {
    await stop();
    return undefined;
  }
  if (size > MAX_BYTES || /^(video|audio)\//.test(contentType) || /\.(mp4|mkv|mov|avi|webm|mp3|m4a|wav)$/i.test(name ?? "")) {
    await stop();
    throw new Error(`${name ?? "The file"} is ${size > MAX_BYTES ? "too big to read" : "a video or a recording"}. Open the link to see it.`);
  }
  return { name: name ?? link.kind, contentType, bytes: new Uint8Array(await res.arrayBuffer()) };
}

/** The file behind a Google link: directly if it is shared with everyone, otherwise through the user's browser. */
export async function readGoogleFile(link: GoogleLink): Promise<GoogleFile> {
  const shared = await fetchShared(link);
  if (shared) return shared;
  if (link.kind === "published" || link.kind === "folder") {
    throw new Error("This one isn't shared with everyone with the link, and Google has no download for it. Open it in the browser.");
  }
  // Through Google's "choose an account" page: it would otherwise use the first account in the browser,
  // often the personal one, when the file is shared with the university's.
  const chooser = `https://accounts.google.com/AccountChooser?${new URLSearchParams({ continue: link.download })}`;
  return waitForDownload(link.id, downloadsFolder(), () => openInBrowser(chooser));
}

/** Text of each slide in the page of a published presentation, which has it for screen readers. */
export function publishedSlides(page: string): string[] {
  return [...page.matchAll(/SK_svgData = '((?:[^'\\]|\\.)*)'/g)].map(([, svg]) => {
    const plain = svg
      .replace(/\\x([0-9a-f]{2})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\u([0-9a-f]{4})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\(.)/g, "$1");
    return [...plain.matchAll(/aria-label="([^"]*)"/g)].map(([, label]) => htmlToText(label)).filter(Boolean).join("\n");
  });
}

/** Names and links of what is in a shared folder. */
export function folderEntries(page: string): Array<{ name: string; url: string }> {
  return [...page.matchAll(/<a href="([^"]+)"[^>]*>(?:(?!<\/a>)[\s\S])*?flip-entry-title">([^<]*)</g)].map(([, url, name]) => ({
    name: htmlToText(name),
    url: htmlToText(url),
  }));
}
