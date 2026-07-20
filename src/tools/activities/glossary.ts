import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getEnrolledCourses } from "../../moodle/client.js";

export function registerGlossaryTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_glossaries",
    {
      title: "List course glossaries",
      description: "Returns the Glossary activities (term/definition entries) in the given courses.",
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
      const result = await callMoodleFunction("mod_glossary_get_glossaries_by_courses", { courseids: ids });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_search_glossary",
    {
      title: "Search a glossary",
      description:
        "Searches for a term within a specific glossary (obtained via moodle_get_glossaries). " +
        "A narrower substitute for general content search, which this Moodle instance doesn't have enabled.",
      inputSchema: {
        glossaryid: z.number().describe("Glossary ID"),
        query: z.string().describe("Search term"),
      },
    },
    async ({ glossaryid, query }) => {
      // Not verified live: no course in the test account uses a Glossary activity.
      const result = await callMoodleFunction("mod_glossary_get_entries_by_search", {
        id: glossaryid,
        query,
        fullsearch: true,
        order: "CONCEPT",
        sort: "ASC",
        from: 0,
        limit: 20,
      });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );
}
