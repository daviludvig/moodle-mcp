import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadName, folderEntries, parseGoogleLink, publishedSlides, readGoogleFile, type GoogleLink } from "../../src/google/drive.js";

const browser = vi.hoisted(() => ({ opened: [] as string[] }));
vi.mock("../../src/auth/sso.js", () => ({ openInBrowser: (url: string) => browser.opened.push(url) }));
vi.mock("../../src/google/downloads.js", () => ({
  downloadsFolder: () => "/downloads",
  waitForDownload: async (id: string, folder: string, open: () => void) => {
    open();
    return { name: `${id}.docx`, contentType: "", bytes: new Uint8Array(1), savedAt: `${folder}/${id}.docx` };
  },
}));
afterEach(() => {
  vi.unstubAllGlobals();
  browser.opened = [];
});

describe("parseGoogleLink", () => {
  it.each([
    ["https://docs.google.com/document/d/ID-1_x/edit?usp=sharing", "document", "https://docs.google.com/document/d/ID-1_x/export?format=docx"],
    ["https://docs.google.com/spreadsheets/d/ID/edit#gid=42", "spreadsheets", "https://docs.google.com/spreadsheets/d/ID/export?format=csv&gid=42"],
    ["https://docs.google.com/presentation/d/ID/edit", "presentation", "https://docs.google.com/presentation/d/ID/export/pptx"],
    ["https://docs.google.com/presentation/d/e/2PACX-ID/pub?start=false", "published", "https://docs.google.com/presentation/d/e/2PACX-ID/pub"],
    ["https://docs.google.com/spreadsheets/d/e/2PACX-ID/pubhtml", "published", "https://docs.google.com/spreadsheets/d/e/2PACX-ID/pub?output=csv"],
    ["https://drive.google.com/file/d/ID/view?usp=sharing", "file", "https://drive.usercontent.google.com/download?id=ID&export=download&confirm=t"],
    ["https://drive.google.com/open?id=ID&resourcekey=K", "file", "https://drive.usercontent.google.com/download?id=ID&export=download&confirm=t&resourcekey=K"],
    ["https://drive.google.com/drive/u/1/folders/ID", "folder", "https://drive.google.com/embeddedfolderview?id=ID#list"],
  ])("%s", (url, kind, download) => {
    expect(parseGoogleLink(url)).toMatchObject({ kind, download });
  });

  it("accepts no other site or address", () => {
    for (const url of ["https://docs.google.com.evil.example/document/d/ID", "https://example.com/?u=https://docs.google.com/document/d/ID", "https://mail.google.com/mail", "file:///docs.google.com/document/d/ID", "https://docs.google.com/forms/d/e/ID/viewform", "nonsense"]) {
      expect(parseGoogleLink(url)).toBeUndefined();
    }
  });
});

describe("readGoogleFile", () => {
  const link = parseGoogleLink("https://docs.google.com/document/d/ID/edit") as GoogleLink;
  const answer = (body: string, init: ResponseInit, url = link.download) =>
    vi.stubGlobal("fetch", async () => Object.defineProperty(new Response(body, init), "url", { value: url }));

  it("reads a file shared with everyone without opening the browser", async () => {
    answer("content", { headers: { "content-type": "application/pdf", "content-disposition": "attachment; filename=\"a.pdf\"; filename*=UTF-8''avalia%C3%A7%C3%A3o.pdf" } });
    const file = await readGoogleFile(link);
    expect(file).toMatchObject({ name: "avaliação.pdf", contentType: "application/pdf" });
    expect([file.savedAt, browser.opened]).toEqual([undefined, []]);
  });

  it.each([
    ["refuses", { status: 401 }, link.download],
    ["limits the requests", { status: 429 }, link.download],
    ["shows a page instead of the file", { headers: { "content-type": "text/html" } }, link.download],
    ["asks to log in", { headers: { "content-type": "text/plain" } }, "https://accounts.google.com/v3/signin"],
  ])("uses the user's own browser when Google %s", async (_name, init, url) => {
    answer("", init, url);
    expect(await readGoogleFile(link)).toMatchObject({ savedAt: "/downloads/ID.docx" });
    // The account chooser first, then the download.
    expect(browser.opened).toEqual([`https://accounts.google.com/AccountChooser?continue=${encodeURIComponent(link.download)}`]);
  });

  it("says when the file is gone, a video, or has no private download", async () => {
    answer("", { status: 404 });
    await expect(readGoogleFile(link)).rejects.toThrow("doesn't exist");
    answer("", { headers: { "content-type": "application/octet-stream", "content-disposition": 'attachment; filename="aula.mp4"' } });
    await expect(readGoogleFile(link)).rejects.toThrow("aula.mp4 is a video");
    answer("", { status: 401 });
    await expect(readGoogleFile(parseGoogleLink("https://drive.google.com/drive/folders/ID") as GoogleLink)).rejects.toThrow("isn't shared");
    expect(browser.opened).toEqual([]);
  });
});

it("reads the text of published slides and the entries of a folder", () => {
  const svg = "\\x3csvg aria-label=\\x22T\\u00edtulo\\x26#xa;\\x22\\x3e\\x3cg aria-label=\\x22Item \\x26amp; mais\\x22\\x3e";
  expect(publishedSlides(`SK_svgData = '${svg}'; SK_svgData = '\\x3csvg\\x3e';`)).toEqual(["Título\nItem & mais", ""]);
  const entry = (name: string, url: string) => `<div><a href="${url}" target="_blank"><div class="flip-entry-info"><div class="flip-entry-title">${name}</div></div></a></div>`;
  expect(folderEntries(entry("Aula 1.pdf", "https://drive.google.com/file/d/A/view?a=1&amp;b=2") + entry("B", "https://drive.google.com/file/d/B/view"))).toEqual([
    { name: "Aula 1.pdf", url: "https://drive.google.com/file/d/A/view?a=1&b=2" },
    { name: "B", url: "https://drive.google.com/file/d/B/view" },
  ]);
  expect(downloadName(null)).toBeUndefined();
});
