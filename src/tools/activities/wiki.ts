import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, resolveCourseIds } from "../../moodle/client.js";
import { json, LIST_TEXT, READ_ONLY } from "../result.js";

// Read-only: mod_wiki_edit_page/new_page (editing) are intentionally left out
// — editing a shared collaborative document is exactly the kind of
// consequential, hard-to-undo action this project avoids automating.
export function registerWikiTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_wikis",
    {
      title: "List course wikis",
      description: "Returns Wiki activities (collaborative pages) in the given courses.",
      annotations: READ_ONLY,
      inputSchema: {
        courseids: z
          .array(z.number())
          .optional()
          .describe("List of course IDs. Omit for this semester's courses."),
      },
    },
    async ({ courseids }) => {
      const ids = await resolveCourseIds(courseids);
      const result = await callMoodleFunction("mod_wiki_get_wikis_by_courses", { courseids: ids });
      return json(result, LIST_TEXT);
    }
  );

  server.registerTool(
    "moodle_get_wiki_pages",
    {
      title: "List pages in a wiki",
      description:
        "Returns the pages of a wiki (obtained via moodle_get_wikis): the student's own or their group's, " +
        "when the wiki has one per person or group. Read a page with moodle_get_wiki_page_content.",
      annotations: READ_ONLY,
      inputSchema: {
        wikiid: z.number().describe("Wiki ID"),
      },
    },
    async ({ wikiid }) => {
      const result = await callMoodleFunction("mod_wiki_get_subwiki_pages", { wikiid, options: { includecontent: 0 } });
      return json(result);
    }
  );

  server.registerTool(
    "moodle_get_wiki_page_content",
    {
      title: "Wiki page content",
      description: "Returns the content of a specific wiki page (obtained via moodle_get_wiki_pages).",
      annotations: READ_ONLY,
      inputSchema: {
        pageid: z.number().describe("Page ID"),
      },
    },
    async ({ pageid }) => {
      const result = await callMoodleFunction("mod_wiki_get_page_contents", { pageid });
      return json(result);
    }
  );
}
