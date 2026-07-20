import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseCallback, validateSignature } from "./sso.js";

function md5(value: string): string {
  return crypto.createHash("md5").update(value, "ascii").digest("hex");
}

function buildCallback(scheme: string, signature: string, token: string, privateToken = "") {
  const payload = privateToken ? `${signature}:::${token}:::${privateToken}` : `${signature}:::${token}`;
  const encoded = Buffer.from(payload, "utf-8").toString("base64");
  return `${scheme}://token=${encoded}`;
}

describe("parseCallback", () => {
  it("decodes o payload base64 e separa assinatura/token/token privado", () => {
    const url = buildCallback("moodlemcp", "SIGVALUE", "TOKENVALUE", "PRIVVALUE");
    expect(parseCallback(url, "moodlemcp")).toEqual({
      signature: "SIGVALUE",
      token: "TOKENVALUE",
      privateToken: "PRIVVALUE",
    });
  });

  it("aceita ausencia do token privado", () => {
    const url = buildCallback("moodlemcp", "SIGVALUE", "TOKENVALUE");
    expect(parseCallback(url, "moodlemcp")).toEqual({
      signature: "SIGVALUE",
      token: "TOKENVALUE",
      privateToken: "",
    });
  });

  it("ignora a barra que o Windows as vezes acrescenta no final da URI", () => {
    const url = buildCallback("moodlemcp", "SIGVALUE", "TOKENVALUE") + "/";
    expect(parseCallback(url, "moodlemcp")).toEqual({
      signature: "SIGVALUE",
      token: "TOKENVALUE",
      privateToken: "",
    });
  });

  it("rejeita URL que nao comeca com o prefixo esperado", () => {
    expect(() => parseCallback("outrascheme://token=abc", "moodlemcp")).toThrow();
  });

  it("rejeita payload decodificado sem token", () => {
    const encoded = Buffer.from("SOEMENTEASSINATURA", "utf-8").toString("base64");
    expect(() => parseCallback(`moodlemcp://token=${encoded}`, "moodlemcp")).toThrow();
  });
});

describe("validateSignature", () => {
  it("aceita a assinatura md5(siteUrl + passport)", () => {
    const siteUrl = "https://presencial.moodle.ufsc.br";
    const passport = "123456789";
    const signature = md5(siteUrl + passport);
    expect(validateSignature(signature, siteUrl, passport)).toBe(true);
  });

  it("aceita a variante http/https (fallback usado pelo app oficial)", () => {
    const passport = "123456789";
    const httpSignature = md5("http://presencial.moodle.ufsc.br" + passport);
    expect(validateSignature(httpSignature, "https://presencial.moodle.ufsc.br", passport)).toBe(true);
  });

  it("rejeita assinatura incorreta", () => {
    expect(validateSignature("assinaturaerrada", "https://presencial.moodle.ufsc.br", "123")).toBe(false);
  });
});
