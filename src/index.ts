import { config } from "dotenv";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { projectRoot } from "./env.js";
import { callMoodleFunction, getCurrentUserId } from "./moodleClient.js";
import { startBrowserLogin } from "./sso.js";

config({ path: path.join(projectRoot, ".env") });

const server = new McpServer({
  name: "moodle-mcp",
  version: "0.1.0",
});

server.registerTool(
  "moodle_whoami",
  {
    title: "Verifica a conexao com o Moodle",
    description: "Confirma a autenticacao e retorna dados basicos do usuario logado no Moodle.",
    inputSchema: {},
  },
  async () => {
    const info = await callMoodleFunction("core_webservice_get_site_info");
    return { content: [{ type: "text", text: JSON.stringify(info, null, 2) }] };
  }
);

server.registerTool(
  "moodle_list_courses",
  {
    title: "Lista os cursos do aluno",
    description: "Retorna os cursos em que o usuario autenticado esta matriculado.",
    inputSchema: {},
  },
  async () => {
    const userid = await getCurrentUserId();
    const courses = await callMoodleFunction("core_enrol_get_users_courses", { userid });
    return { content: [{ type: "text", text: JSON.stringify(courses, null, 2) }] };
  }
);

server.registerTool(
  "moodle_get_course_contents",
  {
    title: "Conteudo/aulas de um curso",
    description:
      "Retorna as secoes, aulas, materiais e atividades de um curso especifico do Moodle.",
    inputSchema: {
      courseid: z.number().describe("ID numerico do curso (obtido via moodle_list_courses)"),
    },
  },
  async ({ courseid }) => {
    const contents = await callMoodleFunction("core_course_get_contents", { courseid });
    return { content: [{ type: "text", text: JSON.stringify(contents, null, 2) }] };
  }
);

server.registerTool(
  "moodle_get_grades",
  {
    title: "Notas do aluno",
    description:
      "Retorna as notas do usuario. Sem courseid, traz o resumo geral de todos os cursos; " +
      "com courseid, traz o detalhamento por item de avaliacao daquele curso.",
    inputSchema: {
      courseid: z
        .number()
        .optional()
        .describe("ID do curso para detalhamento por item. Omitir para resumo geral."),
    },
  },
  async ({ courseid }) => {
    const userid = await getCurrentUserId();
    const result = courseid
      ? await callMoodleFunction("gradereport_user_get_grade_items", { courseid, userid })
      : await callMoodleFunction("gradereport_overview_get_course_grades", { userid });
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  "moodle_get_assignments",
  {
    title: "Tarefas/atividades (assignments)",
    description:
      "Retorna as tarefas (assignments) dos cursos informados, incluindo prazos de entrega. " +
      "Sem courseids, busca em todos os cursos matriculados.",
    inputSchema: {
      courseids: z
        .array(z.number())
        .optional()
        .describe("Lista de IDs de curso. Omitir para todos os cursos matriculados."),
    },
  },
  async ({ courseids }) => {
    let ids = courseids;
    if (!ids || ids.length === 0) {
      const userid = await getCurrentUserId();
      const courses = await callMoodleFunction<Array<{ id: number }>>(
        "core_enrol_get_users_courses",
        { userid }
      );
      ids = courses.map((c) => c.id);
    }
    const params: Record<string, string> = {};
    ids.forEach((id, i) => {
      params[`courseids[${i}]`] = String(id);
    });
    const result = await callMoodleFunction("mod_assign_get_assignments", params);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
  }
);

server.registerTool(
  "moodle_login",
  {
    title: "Faz login no Moodle via navegador",
    description:
      "Abre o navegador para renovar a autenticacao com o Moodle (fluxo SSO). " +
      "Normalmente nao e necessario chamar manualmente: as outras tools disparam isso " +
      "sozinhas quando o token expira. Use se quiser forcar uma renovacao.",
    inputSchema: {},
  },
  async () => {
    await startBrowserLogin();
    return { content: [{ type: "text", text: "Login concluido, token salvo com seguranca (DPAPI)." }] };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Erro fatal no moodle-mcp:", err);
  process.exit(1);
});
