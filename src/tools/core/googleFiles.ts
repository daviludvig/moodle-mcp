import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { folderEntries, parseGoogleLink, publishedSlides, readGoogleFile } from "../../google/drive.js";
import { fileContent, partsContent } from "./files.js";

export function registerGoogleFileTools(server: McpServer): void {
  server.registerTool(
    "moodle_read_google_file",
    {
      title: "Read a Google Drive or Docs link",
      description:
        "Reads a Google Docs, Sheets (one tab), Slides or Drive link found in a course, or lists a shared " +
        "Drive folder. If it isn't shared with everyone, it opens the user's browser: they choose the Google " +
        "account that has access (often the university's), the browser downloads the file, and it is read from " +
        "their Downloads folder, where it stays. Tell the user to expect that before calling. Nothing about their account is kept.",
      // It may open the browser and leave a file in Downloads.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      inputSchema: {
        url: z.string().url().describe("A docs.google.com or drive.google.com address"),
        pages: z
          .string()
          .regex(/^\d+(-\d+)?$/)
          .optional()
          .describe("Pages of a PDF or slides to read, e.g. '120-160' or '12'. Omit to start at the first."),
      },
    },
    async ({ url, pages }) => {
      const link = parseGoogleLink(url);
      if (!link) throw new Error("Not a Google Drive or Docs file. Only docs.google.com and drive.google.com links can be read.");
      const file = await readGoogleFile(link);

      const page = () => new TextDecoder().decode(file.bytes);
      if (link.kind === "folder") {
        const entries = folderEntries(page());
        const text = entries.length
          ? `In this folder:\n${entries.map((e) => `- ${e.name}: ${e.url}`).join("\n")}`
          : "The folder is empty or isn't shared with everyone with the link. Open it in the browser.";
        return { content: [{ type: "text", text }] };
      }
      const next = (range: string) => `moodle_read_google_file with pages "${range}" and url ${url}`;
      if (link.kind === "published" && link.download.includes("/presentation/")) {
        return { content: partsContent("Google Slides", "Slide", publishedSlides(page()), next, pages) };
      }
      const where = file.savedAt ? `Downloaded by the user's browser to: ${file.savedAt}` : "Read from Google, not saved";
      return { content: await fileContent({ ...file, where }, next, pages) };
    }
  );
}
