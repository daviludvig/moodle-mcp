import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { openInBrowser } from "../../auth/sso.js";
import { getMoodleUrl } from "../../env.js";
import { callMoodleFunction, downloadMoodleFile, uploadDraftFile } from "../../moodle/client.js";

interface PluginConfig {
  plugin: string;
  subtype: string;
  name: string;
  value: string;
}

export interface AssignmentSettings {
  id: number;
  cmid: number;
  name: string;
  /** 1 when there is a draft stage. Without it, saving a submission already hands it in. */
  submissiondrafts: number;
  teamsubmission: number;
  configs?: PluginConfig[];
}

interface SubmittedFile {
  filename: string;
  filepath: string;
  filesize: number;
  fileurl: string;
}

interface Submission {
  status?: string;
  plugins?: Array<{
    type: string;
    fileareas?: Array<{ area: string; files?: SubmittedFile[] }>;
    editorfields?: Array<{ name: string; text: string; format: number }>;
  }>;
}

export interface Attempt {
  submission?: Submission;
  teamsubmission?: Submission;
  submissionsenabled?: boolean;
  locked?: boolean;
  canedit?: boolean;
}

interface NewFile {
  name: string;
  size: number;
}

const currentSubmission = (attempt?: Attempt) => attempt?.teamsubmission ?? attempt?.submission;

/** What the student already has in the submission: saving replaces all of it, so it has to be sent again. */
export function savedContent(submission?: Submission) {
  const plugin = (type: string) => submission?.plugins?.find((p) => p.type === type);
  return {
    files: plugin("file")?.fileareas?.find((a) => a.area === "submission_files")?.files ?? [],
    text: plugin("onlinetext")?.editorfields?.find((e) => e.name === "onlinetext"),
  };
}

/** Why these files can't be saved as a draft now, or undefined. Moodle doesn't check all of it itself. */
export function draftProblem(assignment: AssignmentSettings, attempt: Attempt | undefined, files: NewFile[]): string | undefined {
  const setting = (name: string) =>
    assignment.configs?.find((c) => c.subtype === "assignsubmission" && c.plugin === "file" && c.name === name)?.value;
  if (setting("enabled") !== "1") return "This assignment doesn't take files.";
  if (currentSubmission(attempt)?.status === "submitted") return "It was already handed in. Nothing was changed.";
  if (!attempt?.submissionsenabled || attempt.locked || !attempt.canedit) return "This assignment isn't open for submissions now.";

  const { files: saved, text } = savedContent(currentSubmission(attempt));
  if (/@@PLUGINFILE@@|pluginfile\.php/.test(text?.text ?? "")) return "The draft has text with pictures, which would be lost. Add the file on Moodle.";
  const maxFiles = Number(setting("maxfilesubmissions"));
  const total = new Set([...saved.map((f) => f.filepath + f.filename), ...files.map((f) => `/${f.name}`)]).size;
  if (maxFiles && total > maxFiles) {
    const there = saved.length ? ` and the draft already has: ${saved.map((f) => f.filename).join(", ")}` : "";
    return `It takes at most ${maxFiles} file(s)${there}.`;
  }
  const maxBytes = Number(setting("maxsubmissionsizebytes"));
  const big = files.find((f) => maxBytes && f.size > maxBytes);
  if (big) return `${big.name} is larger than this assignment's limit of ${Math.floor(maxBytes / 1024)} KB.`;
  return undefined;
}

async function readAttempt(assignid: number): Promise<Attempt | undefined> {
  return (await callMoodleFunction<{ lastattempt?: Attempt }>("mod_assign_get_submission_status", { assignid })).lastattempt;
}

const answer = (text: string, isError = false) => ({ isError, content: [{ type: "text" as const, text }] });

export function registerSubmissionTools(server: McpServer): void {
  server.registerTool(
    "moodle_save_submission_draft",
    {
      title: "Save files as an assignment draft",
      description:
        "Uploads files from this computer to an assignment as a draft. It never hands anything in: the " +
        "student does that on Moodle. Call it only when the user asks to, for files they named. Files " +
        "already in the draft stay, and one with the same name is replaced. Most assignments have no " +
        "draft stage: for those nothing is uploaded, and the submission page opens in the browser for " +
        "the student to finish.",
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        courseid: z.number().describe("Course ID"),
        cmid: z.number().describe("The assignment's course module id"),
        files: z.array(z.string().min(1)).min(1).max(20).describe("Full paths of the files on this computer"),
      },
    },
    async ({ courseid, cmid, files }) => {
      const paths = files.map((file) => {
        if (!path.isAbsolute(file) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
          throw new Error(`Not a file, or not a full path: ${file}`);
        }
        return { path: file, name: path.basename(file), size: fs.statSync(file).size };
      });
      if (new Set(paths.map((p) => p.name)).size < paths.length) throw new Error("Two of the files have the same name.");

      const { courses } = await callMoodleFunction<{ courses: Array<{ assignments: AssignmentSettings[] }> }>(
        "mod_assign_get_assignments",
        { courseids: [courseid] }
      );
      const assignment = courses.flatMap((c) => c.assignments).find((a) => a.cmid === cmid);
      if (!assignment) throw new Error(`Assignment ${cmid} not found in course ${courseid}.`);

      const page = `${getMoodleUrl()}/mod/assign/view.php?id=${cmid}`;
      const attempt = await readAttempt(assignment.id);
      const problem = draftProblem(assignment, attempt, paths);
      if (problem) return answer(`Nothing was uploaded to "${assignment.name}". ${problem}\n${page}`, true);

      if (!assignment.submissiondrafts) {
        openInBrowser(`${page}&action=editsubmission`);
        return answer(
          `Nothing was uploaded: "${assignment.name}" has no draft stage, so saving would already hand it in. ` +
            `The submission page was opened in the browser. The user has to add the file(s) and save there:\n` +
            paths.map((p) => `- ${p.path}`).join("\n")
        );
      }

      const saved = savedContent(currentSubmission(attempt));
      const kept = saved.files.filter((f) => f.filepath !== "/" || !paths.some((p) => p.name === f.filename));
      let itemid = 0; // Moodle makes the upload area on the first file
      for (const f of kept) itemid = await uploadDraftFile(f.filename, (await downloadMoodleFile(f.fileurl)).bytes, f.filepath, itemid);
      for (const p of paths) itemid = await uploadDraftFile(p.name, fs.readFileSync(p.path), "/", itemid);

      const warnings = await callMoodleFunction<Array<{ message?: string; item?: string }>>("mod_assign_save_submission", {
        assignmentid: assignment.id,
        plugindata: {
          files_filemanager: itemid,
          onlinetext_editor: { text: saved.text?.text ?? "", format: saved.text?.format ?? 1, itemid: 0 },
        },
      });

      // What counts is what Moodle has now, not what it answered.
      const now = currentSubmission(await readAttempt(assignment.id));
      const names = savedContent(now).files.map((f) => f.filename);
      const missing = [...kept.map((f) => f.filename), ...paths.map((p) => p.name)].filter((n) => !names.includes(n));
      const list = `Files there now: ${names.join(", ") || "none"}.\n${page}`;
      if (warnings.length || missing.length || now?.status !== "draft") {
        const why = warnings.map((w) => w.message || w.item).join(" ");
        return answer(`Check "${assignment.name}" on Moodle: the draft was not saved as expected (status: ${now?.status}). ${why}\n${list}`, true);
      }
      const team = assignment.teamsubmission ? " It is a group assignment: the whole group sees this draft." : "";
      return answer(`Saved as a draft in "${assignment.name}". It is NOT handed in: the user has to submit it on Moodle.${team}\n${list}`);
    }
  );
}
