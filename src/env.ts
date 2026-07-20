import { fileURLToPath } from "node:url";
import path from "node:path";

export const projectRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variavel de ambiente ${name} nao configurada`);
  }
  return value;
}

export function getMoodleUrl(): string {
  return requireEnv("MOODLE_URL").replace(/\/+$/, "");
}

export function getService(): string {
  return process.env.MOODLE_SERVICE ?? "moodle_mobile_app";
}

export function getUrlScheme(): string {
  return process.env.MOODLE_MCP_URLSCHEME ?? "moodlemcp";
}
