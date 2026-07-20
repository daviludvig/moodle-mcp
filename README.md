# moodle-mcp

Servidor MCP (Model Context Protocol) que permite ao Claude ler suas notas,
atividades (tarefas) e conteúdo de aulas diretamente do Moodle, usando suas
próprias credenciais de aluno — não requer acesso de administrador.

## Como funciona a autenticação

O token de acesso **nunca fica em texto puro em disco**. Ele é obtido via
login pelo navegador e guardado criptografado com DPAPI (a mesma tecnologia
que o Windows usa para senhas de Wi-Fi salvas) em
`%APPDATA%\moodle-mcp\token.dat` — um arquivo que só a sua conta do Windows,
nesta máquina, consegue decifrar. Mesmo que esse arquivo vaze, é inútil para
qualquer outra pessoa ou computador.

Prioridade de autenticação:

1. **`MOODLE_TOKEN`** como variável de ambiente — só um override manual
   opcional, não é o modo normal de uso.
2. **Cofre criptografado** (`%APPDATA%\moodle-mcp\token.dat`) — modo padrão,
   preenchido pelo login via navegador.
3. **`MOODLE_USERNAME` + `MOODLE_PASSWORD`** no `.env` — fallback só usado se
   os dois acima estiverem vazios, e só funciona se sua instituição permitir
   login direto por senha (não funciona com CAS, como a UFSC).

### Login automático via navegador (SSO)

Quando o token expira ou está ausente, o servidor abre automaticamente uma
página de login do Moodle no seu navegador padrão (o mesmo fluxo que o app
oficial do Moodle usa em sites com CAS/SAML). Você faz login normalmente
(inclusive via CAS), e o token novo é capturado e salvo no cofre criptografado
sozinho — sem copiar/colar nada, e sem nunca tocar no `.env`.

Isso funciona registrando um protocolo customizado (`moodlemcp://`) no
Registro do Windows (`HKEY_CURRENT_USER`, específico da sua conta, fácil de
reverter com `reg delete HKCU\Software\Classes\moodlemcp /f`). O registro é
feito automaticamente na primeira vez que o login é disparado.

**Onde isso é disparado automaticamente:**
- Qualquer tool `moodle_*` que receber um erro de token inválido/expirado do
  Moodle vai abrir o navegador sozinha, esperar você logar (até 3 minutos) e
  repetir a chamada original.
- Isso significa que, se o token expirar no meio de uma conversa com o
  Claude, a ferramenta vai "travar" esperando você completar o login na aba
  que abriu — normal, é só logar e a resposta volta.

## Instalação

```bash
npm install
npm run build
```

## Ferramentas (tools) expostas

| Tool | Descrição |
|---|---|
| `moodle_whoami` | Confirma a autenticação e mostra dados do usuário logado |
| `moodle_list_courses` | Lista os cursos em que você está matriculado |
| `moodle_get_course_contents` | Seções, aulas e materiais de um curso (`courseid`) |
| `moodle_get_grades` | Notas gerais (sem `courseid`) ou detalhadas por curso |
| `moodle_get_assignments` | Tarefas e prazos de entrega, de um ou todos os cursos |
| `moodle_login` | Força a renovação do login via navegador (normalmente não precisa chamar manualmente) |

## Configuração (.env)

```
MOODLE_URL=https://sua-instituicao.moodle.com
MOODLE_SERVICE=moodle_mobile_app
```

Só isso. Nenhuma credencial fica aqui — rode `npm run login` para autenticar
(ver abaixo).

## Como testar

### 1. Testar o login via navegador isoladamente (recomendado primeiro passo)

```bash
npm run build
npm run login
```

O que deve acontecer:
1. Uma aba do navegador abre no endereço de login do Moodle.
2. Se você já estiver logado no navegador, o Moodle pode redirecionar na
   hora; senão, faça login normalmente (CAS, gov.br, etc.).
3. O terminal deve mostrar `Login concluido. Token salvo criptografado em
   %APPDATA%\moodle-mcp\token.dat.`

Se der timeout ("Tempo esgotado esperando o login") ou erro de assinatura,
me avisa com a mensagem exata de erro.

### 2. Testar via Claude Code

O servidor já está registrado (`claude mcp add moodle -s user ...`). Numa
sessão nova do Claude Code, peça para chamar `moodle_whoami`, depois
`moodle_list_courses` e `moodle_get_grades`.

### 3. Testar a renovação automática (opcional)

Para simular um token expirado sem esperar a expiração real: vá em
*Preferências > Chaves de segurança* no Moodle e clique em "Reconfigurar" na
linha do "Moodle mobile web service" (isso invalida o token atual). Depois
peça pro Claude chamar qualquer tool `moodle_*` — o navegador deve abrir
sozinho pedindo login de novo, e a chamada original deve completar depois
que você logar.

## Configuração manual alternativa (Claude Desktop)

Se um dia usar o Claude Desktop em vez do Claude Code, adicione ao
`claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "moodle": {
      "command": "node",
      "args": ["C:\\Users\\davil\\Documents\\moodle-mcp\\dist\\index.js"]
    }
  }
}
```

Não é preciso passar credenciais aqui — o `.env` já resolve isso sozinho.

## Testar com o MCP Inspector

```bash
npx @modelcontextprotocol/inspector node dist/index.js
```
