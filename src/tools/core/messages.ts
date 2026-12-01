import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callMoodleFunction, getCurrentUserId } from "../../moodle/client.js";
import { htmlToText } from "../../moodle/text.js";

// Read-only by design: sending a message is a real, hard-to-undo action
// (e.g. to a professor), so it's intentionally left out of this tool set.
export function registerMessageTools(server: McpServer): void {
  server.registerTool(
    "moodle_get_messages",
    {
      title: "List Moodle conversations",
      description:
        "Returns the student's private message conversations (with professors, classmates, etc.), " +
        "most recent first.",
      inputSchema: {
        limit: z.number().optional().describe("Max number of conversations to return. Defaults to 20."),
      },
    },
    async ({ limit }) => {
      const userid = await getCurrentUserId();
      const result = await callMoodleFunction("core_message_get_conversations", {
        userid,
        limitnum: limit ?? 20,
      });
      return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
    }
  );

  server.registerTool(
    "moodle_get_conversation_messages",
    {
      title: "Read a conversation",
      description:
        "Returns the messages of one private conversation, newest first, as plain text. Get the " +
        "conversation id from moodle_get_messages.",
      inputSchema: {
        conversationid: z.number().describe("Conversation id"),
        limit: z.number().optional().describe("Max number of messages. Defaults to 30."),
      },
    },
    async ({ conversationid, limit }) => {
      const currentuserid = await getCurrentUserId();
      const result = await callMoodleFunction<ConversationMessages>("core_message_get_conversation_messages", {
        currentuserid,
        convid: conversationid,
        limitnum: limit ?? 30,
        newest: 1,
      });
      const names = new Map(result.members.map((m) => [m.id, m.fullname]));
      const messages = result.messages.map((m) => ({
        from: m.useridfrom === currentuserid ? "me" : (names.get(m.useridfrom) ?? m.useridfrom),
        time: new Date(m.timecreated * 1000).toISOString(),
        text: htmlToText(m.text),
      }));
      return { content: [{ type: "text", text: JSON.stringify(messages, null, 2) }] };
    }
  );
}

interface ConversationMessages {
  members: Array<{ id: number; fullname: string }>;
  messages: Array<{ useridfrom: number; text: string; timecreated: number }>;
}
