import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, it } from "vitest";
import { createServer } from "../src/server.js";

// Anything that logs in or out, writes to Moodle or writes files. A new tool must be read-only or go here.
const NOT_READ_ONLY = [
  "moodle_add_to_calendar",
  "moodle_download_course_files",
  "moodle_login",
  "moodle_logout",
  "moodle_mark_attendance",
  "moodle_read_google_file",
  "moodle_save_submission_draft",
];

it("marks every tool that changes nothing as read-only, so apps don't ask before each call", async () => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([createServer("test").connect(serverSide), client.connect(clientSide)]);
  const { tools } = await client.listTools();
  expect(tools.filter((t) => !t.annotations?.readOnlyHint).map((t) => t.name).sort()).toEqual(NOT_READ_ONLY);
  await client.close();
});
