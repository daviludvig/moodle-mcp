import { config } from "dotenv";
import path from "node:path";
import { projectRoot } from "../env.js";
import { startBrowserLogin } from "../auth/sso.js";

config({ path: path.join(projectRoot, ".env"), quiet: true }); // dotenv logs to stdout, which would corrupt the MCP stdio stream

startBrowserLogin()
  .then(() => {
    console.log("Login complete. Token encrypted and saved to %APPDATA%\\moodle-mcp\\token.dat.");
    process.exit(0);
  })
  .catch((err) => {
    console.error("Login failed:", err.message);
    process.exit(1);
  });
