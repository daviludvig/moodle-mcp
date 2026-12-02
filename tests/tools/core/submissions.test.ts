import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const browser = vi.hoisted(() => ({ opened: [] as string[] }));
vi.mock("../../../src/auth/sso.js", () => ({
  openInBrowser: (url: string) => browser.opened.push(url),
  startBrowserLogin: () => Promise.reject(new Error("no login in this test")),
}));

import { resetSession } from "../../../src/moodle/client.js";
import { draftProblem, registerSubmissionTools, savedContent, type AssignmentSettings, type Attempt } from "../../../src/tools/core/submissions.js";

const file = (name: string, value: string) => ({ plugin: "file", subtype: "assignsubmission", name, value });
const assignment: AssignmentSettings = {
  id: 1,
  cmid: 2,
  name: "Report",
  submissiondrafts: 1,
  teamsubmission: 0,
  configs: [file("enabled", "1"), file("maxfilesubmissions", "2"), file("maxsubmissionsizebytes", "1048576")],
};
const open: Attempt = { submissionsenabled: true, locked: false, canedit: true };
const draft = (filenames: string[], text = ""): Attempt => ({
  ...open,
  submission: {
    status: "draft",
    plugins: [
      { type: "file", fileareas: [{ area: "submission_files", files: filenames.map((filename) => ({ filename, filepath: "/", filesize: 1, fileurl: "https://m.edu/" + filename })) }] },
      { type: "onlinetext", editorfields: [{ name: "onlinetext", text, format: 1 }] },
    ],
  },
});
const pdf = { name: "report.pdf", size: 1000 };

describe("draftProblem", () => {
  it("accepts a file for an open assignment, also over one with the same name", () => {
    expect(draftProblem(assignment, open, [pdf])).toBeUndefined();
    expect(draftProblem(assignment, draft(["report.pdf", "data.csv"]), [pdf])).toBeUndefined();
  });

  it("refuses when the work was handed in, or the assignment is closed or locked", () => {
    expect(draftProblem(assignment, { ...open, submission: { status: "submitted" } }, [pdf])).toContain("already handed in");
    expect(draftProblem(assignment, { ...open, teamsubmission: { status: "submitted" } }, [pdf])).toContain("already handed in");
    for (const closed of [undefined, { ...open, canedit: false }, { ...open, locked: true }, { ...open, submissionsenabled: false }]) {
      expect(draftProblem(assignment, closed, [pdf])).toContain("isn't open");
    }
  });

  it("refuses what the assignment's settings don't allow", () => {
    expect(draftProblem({ ...assignment, configs: [file("enabled", "0")] }, open, [pdf])).toContain("doesn't take files");
    expect(draftProblem(assignment, draft(["a.pdf", "b.pdf"]), [pdf])).toContain("at most 2 file(s) and the draft already has: a.pdf, b.pdf");
    expect(draftProblem(assignment, open, [{ name: "big.pdf", size: 2_000_000 }])).toContain("limit of 1024 KB");
  });

  it("refuses to save over text with pictures, which would be lost", () => {
    expect(draftProblem(assignment, draft([], '<img src="https://m.edu/webservice/pluginfile.php/1/x.png">'), [pdf])).toContain("would be lost");
  });
});

it("reads the files and text already in a draft", () => {
  const { files, text } = savedContent(draft(["a.pdf"], "<p>notes</p>").submission);
  expect(files.map((f) => f.filename)).toEqual(["a.pdf"]);
  expect(text).toMatchObject({ text: "<p>notes</p>", format: 1 });
  expect(savedContent(undefined)).toEqual({ files: [], text: undefined });
});

// The whole tool against a Moodle that behaves like mod_assign's save_submission: what is saved replaces
// everything there was, and without a draft stage saving hands the work in. Not run on a real Moodle.
describe("moodle_save_submission_draft", () => {
  const SITE = "https://moodle.example.edu";
  let dir: string;
  let client: Client;
  let moodle: { drafts: number; status: string; files: Map<string, string>; text: string; areas: Map<number, Map<string, string>>; saves: number; dropFiles: boolean };

  const saveDraft = async (files: string[]) => {
    const result = await client.callTool({ name: "moodle_save_submission_draft", arguments: { courseid: 7, cmid: 2, files } });
    return { error: !!result.isError, text: (result.content as Array<{ text: string }>)[0].text };
  };
  const write = (name: string, content: string) => {
    fs.writeFileSync(path.join(dir, name), content);
    return path.join(dir, name);
  };

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "moodle-draft-"));
    browser.opened = [];
    vi.stubEnv("MOODLE_URL", SITE);
    vi.stubEnv("MOODLE_TOKEN", "token");
    resetSession();
    moodle = { drafts: 1, status: "new", files: new Map(), text: "", areas: new Map(), saves: 0, dropFiles: false };
    const reply = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    vi.stubGlobal("fetch", async (input: URL | string, init?: RequestInit) => {
      const url = new URL(input);
      if (url.pathname === "/webservice/pluginfile.php") return new Response(moodle.files.get(url.searchParams.get("f") ?? ""), { headers: { "content-type": "text/plain" } });
      if (url.pathname === "/webservice/upload.php") {
        const form = init?.body as FormData;
        expect(form.get("token")).toBe("token");
        const id = Number(form.get("itemid")) || 100 + moodle.areas.size;
        const upload = form.get("file") as File;
        if (!moodle.areas.has(id)) moodle.areas.set(id, new Map());
        moodle.areas.get(id)?.set(upload.name, await upload.text());
        return reply([{ itemid: id, filename: upload.name }]);
      }
      const p = init?.body as URLSearchParams;
      switch (p.get("wsfunction")) {
        case "mod_assign_get_assignments":
          return reply({ courses: [{ id: 7, assignments: [{ ...assignment, submissiondrafts: moodle.drafts }] }] });
        case "mod_assign_get_submission_status":
          return reply({
            lastattempt: {
              ...open,
              submission: {
                status: moodle.status,
                plugins: [
                  { type: "file", fileareas: [{ area: "submission_files", files: [...moodle.files.keys()].map((filename) => ({ filename, filepath: "/", fileurl: `${SITE}/webservice/pluginfile.php?f=${encodeURIComponent(filename)}` })) }] },
                  { type: "onlinetext", editorfields: [{ name: "onlinetext", text: moodle.text, format: 1 }] },
                ],
              },
            },
          });
        case "mod_assign_save_submission":
          moodle.saves++;
          moodle.files = moodle.dropFiles ? new Map() : new Map(moodle.areas.get(Number(p.get("plugindata[files_filemanager]"))));
          moodle.text = p.get("plugindata[onlinetext_editor][text]") ?? "";
          moodle.status = moodle.drafts ? "draft" : "submitted";
          return reply([]);
        default:
          throw new Error(`Unexpected call: ${p.get("wsfunction")}`); // submit_for_grading included
      }
    });
    const server = new McpServer({ name: "test", version: "1" });
    registerSubmissionTools(server);
    client = new Client({ name: "test", version: "1" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
  });
  afterEach(async () => {
    await client.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    resetSession();
    fs.rmSync(dir, { recursive: true });
  });

  it("saves the file as a draft and says it wasn't handed in", async () => {
    const { error, text } = await saveDraft([write("relatório ação.txt", "v1")]);
    expect(error).toBe(false);
    expect(text).toContain("NOT handed in");
    expect(moodle.status).toBe("draft");
    expect([...moodle.files]).toEqual([["relatório ação.txt", "v1"]]);
  });

  it("keeps the other files and the text of the draft, and replaces the file with the same name", async () => {
    moodle.status = "draft";
    moodle.files = new Map([["data.csv", "old data"], ["report.txt", "old report"]]);
    moodle.text = "<p>my notes</p>";
    expect((await saveDraft([write("report.txt", "new report")])).error).toBe(false);
    expect(Object.fromEntries(moodle.files)).toEqual({ "data.csv": "old data", "report.txt": "new report" });
    expect(moodle.text).toBe("<p>my notes</p>");
  });

  it("sends nothing when saving would hand the work in, and opens the page instead", async () => {
    moodle.drafts = 0;
    const { error, text } = await saveDraft([write("report.txt", "x")]);
    expect(error).toBe(false);
    expect(text).toContain("Nothing was uploaded");
    expect(browser.opened).toEqual([`${SITE}/mod/assign/view.php?id=2&action=editsubmission`]);
    expect([moodle.saves, moodle.areas.size, moodle.status]).toEqual([0, 0, "new"]);
  });

  it("changes nothing in work already handed in", async () => {
    moodle.status = "submitted";
    const { error, text } = await saveDraft([write("report.txt", "x")]);
    expect(error).toBe(true);
    expect(text).toContain("already handed in");
    expect([moodle.saves, moodle.areas.size]).toEqual([0, 0]);
  });

  it("reports a failure when Moodle doesn't have the file afterwards", async () => {
    moodle.dropFiles = true;
    const { error, text } = await saveDraft([write("report.txt", "x")]);
    expect(error).toBe(true);
    expect(text).toContain("not saved as expected");
  });

  it("refuses a relative path, a folder and a missing file before calling Moodle", async () => {
    for (const bad of ["report.txt", dir, path.join(dir, "missing.pdf")]) expect((await saveDraft([bad])).text).toContain("Not a file");
    expect(moodle.saves).toBe(0);
  });
});
