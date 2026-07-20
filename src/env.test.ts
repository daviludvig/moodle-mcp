import { afterEach, describe, expect, it } from "vitest";
import { getMoodleUrl, getService, getUrlScheme, requireEnv } from "./env.js";

const KEYS = ["MOODLE_URL", "MOODLE_SERVICE", "MOODLE_MCP_URLSCHEME", "TEST_VAR"];

afterEach(() => {
  for (const key of KEYS) delete process.env[key];
});

describe("requireEnv", () => {
  it("retorna o valor quando definido", () => {
    process.env.TEST_VAR = "valor";
    expect(requireEnv("TEST_VAR")).toBe("valor");
  });

  it("lanca erro quando ausente", () => {
    expect(() => requireEnv("TEST_VAR")).toThrow();
  });
});

describe("getMoodleUrl", () => {
  it("remove barras finais", () => {
    process.env.MOODLE_URL = "https://presencial.moodle.ufsc.br///";
    expect(getMoodleUrl()).toBe("https://presencial.moodle.ufsc.br");
  });
});

describe("getService", () => {
  it("usa moodle_mobile_app como padrao", () => {
    expect(getService()).toBe("moodle_mobile_app");
  });

  it("respeita MOODLE_SERVICE quando definido", () => {
    process.env.MOODLE_SERVICE = "outro_servico";
    expect(getService()).toBe("outro_servico");
  });
});

describe("getUrlScheme", () => {
  it("usa moodlemcp como padrao", () => {
    expect(getUrlScheme()).toBe("moodlemcp");
  });
});
