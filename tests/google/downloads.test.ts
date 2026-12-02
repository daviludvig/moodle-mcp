import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { downloadOrigin, downloadsFolder, waitForDownload } from "../../src/google/downloads.js";

const GOOGLE = "HostUrl=https://drive.usercontent.google.com/download?id=x";
let dir: string;
let marks: Record<string, string | null | undefined>;
let id = 0;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "downloads-"));
  marks = {};
  id++;
});
afterEach(() => fs.rmSync(dir, { recursive: true }));

const put = (name: string, content: string, mark?: string | null) => {
  fs.writeFileSync(path.join(dir, name), content);
  marks[name] = mark;
};
const wait = (open: () => void, waitMs = 2000, answerMs = 5000) =>
  waitForDownload(String(id), dir, open, { origin: (file) => marks[path.basename(file)], waitMs, pollMs: 20, answerMs });

describe("waitForDownload", () => {
  it("reads the file Google sent once it is complete", async () => {
    put("old.pdf", "from before", GOOGLE);
    const file = await wait(() => {
      put("report.docx.crdownload", "hal");
      setTimeout(() => {
        fs.rmSync(path.join(dir, "report.docx.crdownload"));
        put("report.docx", "whole", GOOGLE);
      }, 80);
    });
    expect([file.name, Buffer.from(file.bytes).toString(), file.savedAt]).toEqual(["report.docx", "whole", path.join(dir, "report.docx")]);
  });

  it("never reads something else the user saved meanwhile", async () => {
    const other = () => {
      put("bank statement.pdf", "private", "HostUrl=https://bank.example/");
      put("my notes.docx", "private", null);
    };
    await expect(wait(other, 300)).rejects.toThrow("hasn't arrived");
    id++;
    const both = await wait(() => {
      put("diary.txt", "private", null);
      put("right.pdf", "shared", GOOGLE);
    });
    expect(both.name).toBe("right.pdf");
  });

  it("where the system doesn't note origins, takes the new file only if it is the only one", async () => {
    expect((await wait(() => put("only.pdf", "x", undefined))).name).toBe("only.pdf");
    id++;
    await expect(
      wait(() => {
        put("one.pdf", "x", undefined);
        put("two.pdf", "x", undefined);
      }, 300)
    ).rejects.toThrow("hasn't arrived");
  });

  it("answers soon, keeps waiting, and finds a file that arrived after the answer without opening the browser again", async () => {
    let opened = 0;
    const open = () => void opened++;
    await expect(wait(open, 5000, 60)).rejects.toThrow("hasn't arrived");
    put("late.pdf", "x", GOOGLE);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((await wait(open)).name).toBe("late.pdf");
    expect(opened).toBe(1);
  });

  it("opens the page again when asked again and there is still no file, as after choosing the wrong account", async () => {
    let opened = 0;
    const open = () => {
      if (++opened === 2) put("right account.pdf", "x", GOOGLE);
    };
    await expect(wait(open, 5000, 60)).rejects.toThrow("choose another one");
    expect((await wait(open)).name).toBe("right account.pdf");
    expect(opened).toBe(2);
  });

  it("opens the browser once when the app asks again during a slow login, and again after a failure", async () => {
    let opened = 0;
    const slow = () => {
      opened++;
      setTimeout(() => put("slow.pdf", "x", GOOGLE), 100);
    };
    const [a, b] = await Promise.all([wait(slow), wait(slow)]);
    expect([a.name, b.name, opened]).toEqual(["slow.pdf", "slow.pdf", 1]);
    id++;
    await expect(wait(() => {}, 60)).rejects.toThrow();
    expect((await wait(() => put("second.pdf", "x", GOOGLE))).name).toBe("second.pdf");
  });
});

it("finds this system's Downloads folder", () => {
  expect(path.isAbsolute(downloadsFolder())).toBe(true);
});

it.runIf(process.platform === "win32")("reads the mark Windows puts on downloads", () => {
  put("marked.txt", "x");
  fs.writeFileSync(path.join(dir, "marked.txt:Zone.Identifier"), "[ZoneTransfer]\r\nZoneId=3\r\n" + GOOGLE);
  expect(downloadOrigin(path.join(dir, "marked.txt"))).toContain("drive.usercontent.google.com");
  put("plain.txt", "x");
  expect(downloadOrigin(path.join(dir, "plain.txt"))).toBeNull();
});
