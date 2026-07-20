import { config } from "dotenv";
import path from "node:path";
import { projectRoot } from "./env.js";
import { startBrowserLogin } from "./sso.js";

config({ path: path.join(projectRoot, ".env") });

startBrowserLogin()
  .then(() => {
    console.log("Login concluido. Token salvo criptografado em %APPDATA%\\moodle-mcp\\token.dat.");
    process.exit(0);
  })
  .catch((err) => {
    console.error("Falha no login:", err.message);
    process.exit(1);
  });
