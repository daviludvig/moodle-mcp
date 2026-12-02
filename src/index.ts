#!/usr/bin/env node
import { config } from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { projectRoot } from "./env.js";
import { createServer } from "./server.js";

config({ path: path.join(projectRoot, ".env"), quiet: true }); // dotenv logs to stdout, which would corrupt the MCP stdio stream

const { version } = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf-8"));

createServer(version)
  .connect(new StdioServerTransport())
  .catch((err) => {
    console.error("Fatal error in moodle-mcp:", err);
    process.exit(1);
  });
