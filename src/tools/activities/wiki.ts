import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getEnrolledCourses } from "../../moodle/client.js";

// Read-only: mod_wiki_edit_page/new_page (editing) are intentionally left out
// — editing a shared collaborative document is exactly the kind of
// consequential, hard-to-undo action this project avoids automating.
export function registerWikiTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_wikis",
    {
      title: "List course wikis",
      description: "Returns Wiki activities (collaborative pages) in the given courses.",
      inputSchema: {
        courseids: z
          .array(z.number())
          .optional()
          .describe("List of course IDs. Omit for all enrolled courses."),
      },
    },
    async ({ courseids }) => {
      let ids = courseids;
      if (!ids || ids.length === 0) {
        const courses = await getEnrolledCourses();
        ids = courses.map((c) => c.id);
      }
      const result = await callMoodleFunction("mod_wiki_get_wikis_by_courses", { courseids: ids });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_wiki_pages",
    {
      title: "List pages in a wiki",
      description:
        "Returns the pages in a wiki's subwiki (obtained via mod_wiki_get_subwikis — you may need to " +
        "ask for the subwiki ID separately if this errors, wikis with group/individual modes can have " +
        "more than one).",
      inputSchema: {
        subwikiid: z.number().describe("Subwiki ID"),
      },
    },
    async ({ subwikiid }) => {
      // Not verified live: no course in the test account uses a Wiki activity.
      const result = await callMoodleFunction("mod_wiki_get_subwiki_pages", { subwikiid });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_wiki_page_content",
    {
      title: "Wiki page content",
      description: "Returns the content of a specific wiki page (obtained via moodle_get_wiki_pages).",
      inputSchema: {
        pageid: z.number().describe("Page ID"),
      },
    },
    async ({ pageid }) => {
      // Not verified live: no course in the test account uses a Wiki activity.
      const result = await callMoodleFunction("mod_wiki_get_page_contents", { pageid });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
