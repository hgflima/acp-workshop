# ACP Workshop — código hands-on por bloco

Implementações mínimas de um **agente ACP** (Agent Client Protocol) em TypeScript,
uma por bloco hands-on do workshop de 4h. Um client harness compartilhado
(`src/run-client.ts`) dirige cada agente por stdio, sem precisar de um editor.

## Setup

```bash
npm install
```

Requer Node 18+ (usa `crypto.randomUUID` e Web Streams). Os scripts usam `tsx`.

## Blocos

| Bloco | Foco | Rodar |
|------|------|-------|
| **2 — Init + Session** | handshake `initialize`, capabilities, `newSession` | `npm run block2` |
| **3 — Prompt Turn** | `plan`, `agent_thought_chunk`, `agent_message_chunk` em streaming, cancelamento | `npm run block3` |
| **4 — Capabilities** | `fs/read_text_file`, tool_call + diff, `request_permission`, `fs/write_text_file` | `npm run block4` |

Cada `npm run blockN` sobe o agente do bloco e envia um prompt de exemplo.
Passe outro prompt assim:

```bash
npx tsx src/run-client.ts src/block3-prompt/agent.ts "seu prompt aqui"
```

## Exemplos por módulo

Aqui o papel se inverte: **sua aplicação é o client ACP** e dirige agentes reais
(claude, codex, opencode) como subprocessos.

| Script | O que demonstra |
|---|---|
| `m1-raw` | JSON-RPC cru por stdio, sem SDK: `initialize` → `session/new` → `session/prompt`, com cada linha do wire logada |
| `m1-diff` | compara o `initialize` de dois agentes lado a lado (capabilities, `authMethods`, `agentInfo`) |
| `m2-handshake` | handshake com o SDK (`client().connectWith`), capabilities negociadas e duas sessões concorrentes na mesma conexão |
| `m3-reducer` | `session/update` como união discriminada: um reducer puro acumula o estado da sessão e a UI é derivada dele |
| `m4-permissions` | `session/request_permission` decidido por política da aplicação (permissiva vs restritiva), com `fs/*` auditado |
| `m5-context` | contexto da aplicação no prompt: MCP server próprio via `mcpServers` no `session/new` e resource embutido com fallback conforme `promptCapabilities.embeddedContext` |
| `m6-orchestrator` | a aplicação como orquestradora: registry de agentes, roteamento por tipo de tarefa, concorrência e escalonamento |

Convenção: `npm run <script> -- <claude|codex|opencode>` (o `m1-diff` recebe dois
agentes, o `m4-permissions` recebe também `<permissiva|restritiva>` e o
`m6-orchestrator` aceita os agentes como override opcional). A execução real exige
o agente correspondente instalado e autenticado; sem ele, `npm run typecheck` é o
gate mínimo de verificação.

### Módulo 1 — atalhos prontos

```bash
npm run m1                # exemplo principal (m1-raw) com o agente padrão: claude
npm run m1 -- codex       # mesmo exemplo, trocando o agente
npm run m1-diff-demo      # compara o initialize de claude e codex lado a lado
npm run m1-diff -- claude opencode   # comparando outro par de agentes
```

## Regras que valem para todo agente ACP

- **stdout é do protocolo.** JSON-RPC trafega no stdout; todo log vai para
  **stderr** (`console.error`). Um `console.log` solto corrompe a conexão.
- **Um turno emite vários `session/update`** e termina respondendo ao
  `session/prompt` com um `stopReason` (`end_turn`, `cancelled`, …).
- **Cancelamento não é erro.** Ao receber `session/cancel`, aborte e responda
  com `stopReason: "cancelled"` — nunca propague exceção.
- **Só use uma capability se o client a anunciou** no `initialize`
  (fs, terminal). Caso contrário, a chamada é proibida pela spec.

## Ligar num editor real (Zed)

Estes agentes falam ACP por stdio, então servem como `agent_servers` no Zed.
Aponte o comando para `npx tsx <caminho>/agent.ts` e o editor vira o client.

## Nota sobre a API do SDK

O código usa as classes `AgentSideConnection` / `ClientSideConnection`
(claras para ensinar e alinhadas à doc). No SDK 1.3+ elas estão marcadas como
deprecated em favor dos builders `agent({ name }).connect(stream)` e
`client({ name }).connectWith(...)`; a migração é direta e o modelo de
conceitos (initialize → session → prompt turn → updates) é idêntico.

Referências: https://agentclientprotocol.com · SDK: `@agentclientprotocol/sdk`
