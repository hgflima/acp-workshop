# Plano de implementação — Módulo 7: TUI multi-agente como cliente ACP

> Change: `C-0001-m7-tui-client-acp` · Spec: `spec.md` (mesma pasta)
> Lista de tarefas executável: `todo.md`
> Status: aguardando aprovação humana · Data: 2026-07-24

---

## Context

O workshop tem seis módulos que provam a tese do ACP no plano do protocolo, mas param no
`console.log`: o M3 (`src/m3-reducer/render.ts`) reduz o stream de `session/update` e imprime
linhas soltas. Falta a prova pelo ângulo da experiência — *o stream é uma view-model completa;
qualquer interface pode ser derivada dela sem que o protocolo mude*.

O M7 constrói `src/m7-tui/`: uma TUI em Ink que atua como cliente ACP, roda contra `claude`,
`codex` e `opencode`, e degrada com nome próprio onde o agente não emite. Como fecho de
workshop, ele também precisa rodar **offline** (modo replay a partir de `.jsonl` versionado),
porque a demo não pode depender de auth nem de rede na hora da apresentação.

Resultado pretendido: `npm run m7-replay` roda a TUI inteira sem agente instalado;
`npm run m7 -- claude` mostra o mesmo reducer virando interface viva; e o repo ganha seu
primeiro `npm test`.

### Fatos verificados durante o planejamento

| # | Fato | Fonte | Consequência no plano |
|---|---|---|---|
| P1 | `connect(stream)` + `conn.agent.request(initialize)` já é padrão no repo | `src/m6-orchestrator/runtime.ts:52-81` | DD1 não inventa nada; T8/T9 seguem esse molde |
| P2 | `ActiveSession` expõe `sessionId`, `modes`, `prompt`, `nextUpdate`, `dispose` | `sdk/dist/acp.d.ts:306-362` | DD13 (`/clear`) e DD14 (`/mode`) são viáveis como descritos |
| P3 | `ContentChunk.messageId` é opcional (`MessageId \| null`) | `sdk/dist/schema/types.gen.d.ts:3494` | fallback de DD3 é obrigatório, não defensivo |
| P4 | Ink 7.1.1: `engines.node >=22`; `@types/react` e `react-devtools-core` são peers **opcionais** | `npm view ink` | RNF4 fecha em exatamente 3 dependências |
| P5 | `RenderOptions` tem `exitOnCtrlC`, `patchConsole`, `incrementalRendering`, `interactive`, `alternateScreen`; `useStdin().isRawModeSupported` existe | docs oficiais do Ink 7 | F4–F8 do spec confirmados; DD7 e DD9 saem como escritos |
| P6 | `claude`, `codex` e `opencode` estão instalados nesta máquina | `which` | verificação manual com agente real é executável nos checkpoints |
| P7 | O SDK também emite `plan_update` e `plan_removed`, além de `plan` | `types.gen.d.ts:3449` | caem no ramo "update desconhecido → estado intocado" (mesma tolerância do M3) |

---

## Restrições que governam o plano

| Origem | Restrição |
|---|---|
| RNF4 | exatamente 3 dependências novas: `ink`, `react`, `@types/react` |
| RNF5 | ≤ 1500 linhas de runtime no módulo · nenhum arquivo > 180 linhas |
| RNF1 | `transcript.ts`, `commands.ts`, `permissions.ts` sem React/Ink/Node I/O |
| Never | não importar de outra pasta `src/mN-*` (módulos autocontidos) |
| Never | não hardcodar slash commands de agente · não inventar `PermissionOption` |
| Ask first | tocar em `src/m1-*`…`src/m6-*` (só `README.md` está autorizado, por DD12) |

**Decisão de estrutura (aprovada no refino do plano):** dois arquivos além do mapa do spec,
para que nenhum arquivo passe de 180 linhas — `connect.ts` (spawn/handshake/auth/ring de
stderr, extraído de `session.ts`) e `ui/useSourceLifecycle.ts` (subscribe + troca de source +
token de geração, extraído de `App.tsx`).

**Verificação com agente real (aprovada):** executada por mim nos checkpoints 4 e 5 —
`npm run m7 -- claude` e `npm run m7 -- opencode`, com relato do que foi observado.

---

## Grafo de dependências

```
T1 types.ts + package.json/tsconfig (contrato ClientEvent/SessionSource)
 ├── T2 transcript.ts  ★ puro ─────────────┐
 ├── T6 commands.ts    ★ puro ─────────┐   │   (T2/T6/T7 são paralelizáveis
 ├── T7 permissions.ts ★ puro ─────┐   │   │    entre si depois do T1)
 └── T3 replay.ts + fixtures ──────┼───┼───┤
                                   │   │   │
      T4 UI mínima (main/App/TranscriptView/StatusBar/useSpinner) ←┘
       └── T5 Composer + teclado
            ├── T6b CommandPalette
            └── T7b PermissionModal + --policy
                 └── T8 agents.ts + connect.ts (spawn/handshake)
                      └── T9 session.ts (loop, prompt, cancel, ponte de permissão)
                           ├── T10 saída/diagnóstico (DD9, /quit, painel de stderr)
                           ├── T11 /clear · /mode · /agent (useSourceLifecycle)
                           └── T12 --record
                                └── T13 docs (techtalk M7, index, README/DD12)
```

Fatia vertical escolhida: **fixture → SessionSource → transcript → tela** (T1→T4) é o primeiro
caminho completo, e ele é offline. Tudo depois é largura sobre um caminho que já funciona.

---

## Orçamento de linhas (RNF5, alvo ~1415)

| Arquivo | Alvo | Tarefa |
|---|---|---|
| `types.ts` | 45 | T1 |
| `transcript.ts` | 150 | T2 |
| `replay.ts` | 150 | T3 / T12 |
| `main.tsx` | 90 | T4 |
| `ui/App.tsx` | 130 | T4 → T11 |
| `ui/TranscriptView.tsx` | 140 | T4 |
| `ui/StatusBar.tsx` | 70 | T4 |
| `ui/useSpinner.ts` | 20 | T4 |
| `ui/Composer.tsx` | 95 | T5 |
| `commands.ts` | 100 | T6 |
| `ui/CommandPalette.tsx` | 70 | T6 |
| `permissions.ts` | 60 | T7 |
| `ui/PermissionModal.tsx` | 85 | T7 |
| `agents.ts` | 60 | T8 |
| `connect.ts` | 120 | T8 |
| `session.ts` | 150 | T9 |
| `ui/useSourceLifecycle.ts` | 80 | T11 |
| **total runtime** | **~1415** | — |

`wc -l` do runtime (excluindo `*.test.ts`) é conferido em todo checkpoint.

---

## Tarefas

### T1 — Fundação: dependências, tsconfig e o contrato `SessionSource`

**Descrição:** instalar as 3 dependências, ligar JSX no tsconfig, criar os 4 scripts npm e
escrever `types.ts` — a união `ClientEvent` e a interface `SessionSource` de DD2, que é o
contrato que agente real e replay implementam e que trava a interface de todas as tarefas
seguintes.

**Critérios de aceitação:**
- [ ] `package.json` ganha exatamente `ink@^7.1.1`, `react@^19.2.0` (deps) e `@types/react@^19.2.0` (dev); scripts `m7`, `m7-tui`, `m7-replay`, `test` conforme o spec
- [ ] `tsconfig.json` altera **apenas** `jsx: "react-jsx"` e `include` com `src/**/*.tsx`
- [ ] `types.ts` exporta `ClientEvent`, `SessionSource`, `SourceInfo`, `TranscriptItem`, `TranscriptState`, `PolicyName` e não importa React, Ink nem `node:*`

**Verificação:**
- [ ] `npm run typecheck` limpo
- [ ] `npm ls ink react @types/react` resolve
- [ ] `git diff package.json` mostra 3 dependências e nenhuma transitiva declarada

**Dependências:** nenhuma · **Escopo:** S (3 arquivos)

**Arquivos:** `package.json`, `tsconfig.json`, `src/m7-tui/types.ts`

---

### T2 — `transcript.ts`: a view-model pura ★

**Descrição:** o coração do módulo e a prática guiada do M7. `reduceTranscript(state, event)`
projeta a mesma união discriminada do M3 numa linha do tempo, com a fronteira de item de DD3
(`messageId` quando houver, alternância como fallback) e `splitClosedAndLive` com a barreira de
prefixo de DD4. Inclui `observed` (DD10) e a nota única de degradação ao fim do primeiro turno.

**Critérios de aceitação:**
- [ ] Todos os casos da tabela de testes do spec cobertos, com **100% de ramos**: concatenação, `messageId` diferente abrindo item, ausência de `messageId` concatenando, `tool_call_update` sem `tool_call` prévio, ordem preservada quando tool call corta a mensagem, `sessionUpdate` desconhecido devolvendo o estado intocado, `usage_update`/`current_mode_update`, `{kind:"note"}` virando item de sistema
- [ ] `splitClosedAndLive`: tool call `in_progress` segura a barreira; tudo terminal → `live` vazio
- [ ] **Teste extra (risco de `<Static>`):** replayando a fixture rica evento a evento, o array `closed` é **monotônico** — nunca encolhe, nunca reordena, nenhum item já fechado muda de conteúdo
- [ ] Ao primeiro `stop`, emite **um único** item de sistema nomeando o que não veio (thought/plan/usage/commands); nunca emite de novo nos turnos seguintes
- [ ] Zero import de React, Ink ou `node:*`

**Verificação:**
- [ ] `npm test` verde
- [ ] `node --import tsx --test --experimental-test-coverage 'src/m7-tui/transcript.test.ts'` mostra 100% de ramos

**Dependências:** T1 · **Escopo:** M (2 arquivos, o mais denso do plano)

**Arquivos:** `src/m7-tui/transcript.ts`, `src/m7-tui/transcript.test.ts`

---

### T3 — `replay.ts` + fixtures: a fonte offline

**Descrição:** `parseRecordedLine` (validação estrita do envelope de DD6) e `ReplaySource`,
implementando `SessionSource` a partir de um `.jsonl`, com `dt` capado em 400 ms e `--speed`.
As duas fixtures são **escritas à mão** (DD11), com nome neutro e primeira linha declarando a
procedência sintética.

**Critérios de aceitação:**
- [ ] `fixtures/turno-rico.jsonl` (thoughts + plan + 3 tool calls de kinds distintos + permissão + usage + commands) e `fixtures/turno-minimo.jsonl` (2 turnos só de mensagens); primeira linha de cada = `{"dt":0,"kind":"note","text":"fixture sintética — escrita à mão"}`
- [ ] `parseRecordedLine`: linha válida de cada `kind` desserializa; malformada é **rejeitada com mensagem em pt-BR**, nunca silenciosamente ignorada
- [ ] Teste: ambas as fixtures parseiam linha a linha e, alimentadas em `reduceTranscript`, produzem transcript não-vazio
- [ ] `ReplaySource` implementa a interface inteira; o evento de permissão carrega um `respond` que apenas avança o roteiro (o modal não sabe que é replay); `newSession()` rebobina (DD13)
- [ ] Nenhuma fixture contém caminho pessoal, token ou segredo (revisão manual obrigatória — regra `Never`)

**Verificação:**
- [ ] `npm test` verde
- [ ] `grep -rn "$HOME\|henriquelima\|sk-" src/m7-tui/fixtures/` vazio

**Dependências:** T1, T2 (só para o teste de integração) · **Escopo:** M (3 arquivos)

**Arquivos:** `src/m7-tui/replay.ts`, `src/m7-tui/fixtures/turno-rico.jsonl`, `src/m7-tui/fixtures/turno-minimo.jsonl`, `src/m7-tui/permissions.test.ts` (parte de `parseRecordedLine`)

---

### ✅ Checkpoint 1 — Núcleo puro
- [ ] `npm run typecheck` limpo · `npm test` verde
- [ ] Cobertura de ramos em `transcript.ts` e `parseRecordedLine` = 100%
- [ ] `wc -l` dentro do orçamento até aqui (~350 linhas de runtime)
- [ ] Revisão humana: a fronteira de item de DD3 está fiel ao spec?

---

### T4 — Primeira fatia vertical: fixture na tela

**Descrição:** `main.tsx` (parse de argv → `createSource` → `render`), `ui/App.tsx` (estado +
subscribe), `ui/TranscriptView.tsx` (`<Static>` para o prefixo fechado + área viva),
`ui/StatusBar.tsx` e `ui/useSpinner.ts`. Sem teclado ainda: **autoplay** do roteiro. É aqui que
o risco Ink+React19+tsx e o risco `<Static>` morrem.

**Critérios de aceitação:**
- [ ] `npm run m7-replay` renderiza o turno rico inteiro: mensagem, pensamento, plano com `n/total`, três tool calls com spinner girando e trocando para `✔`/`✖`, barra de status com modo e tokens
- [ ] As cinco classes de RF3 são distinguíveis num screenshot estático, sem legenda
- [ ] Tool call `in_progress` segura a barreira: nada abaixo dela congela cedo, nenhum spinner fica preso ao fim
- [ ] `render()` com `exitOnCtrlC: false`, `incrementalRendering: true`, `alternateScreen` vindo da flag `--alt-screen` (padrão `false`)
- [ ] Componente algum lê `process.argv` ou processo filho (regra de camada)
- [ ] Sem TTY: autoplay até o fim, desmonta, **exit 0**

**Verificação:**
- [ ] `npm run m7-replay` (inspeção visual)
- [ ] `npm run m7-replay | cat; echo $?` → sem ANSI, sem exceção de raw mode, `0`
- [ ] `npm run m7 -- --replay src/m7-tui/fixtures/turno-minimo.jsonl` não desenha painel vazio e mostra a nota de ausência (RNF2)

**Dependências:** T2, T3 · **Escopo:** L (5 arquivos) — se passar de 2 h, dividir em "render estático" e "spinner/status"

**Arquivos:** `src/m7-tui/main.tsx`, `src/m7-tui/ui/App.tsx`, `src/m7-tui/ui/TranscriptView.tsx`, `src/m7-tui/ui/StatusBar.tsx`, `src/m7-tui/ui/useSpinner.ts`

---

### T5 — Composer: teclado, turno em voo e a guarda de RNF3

**Descrição:** input próprio via `useInput` (nada de `ink-text-input`, que brigaria com
`Tab`/`↑`/`↓` do autocomplete), guardado por `isRawModeSupported`. Enter envia; durante o turno
o composer bloqueia com indicação clara; `Esc` cancela o turno em voo. No replay, Enter com
texto mostra o texto do usuário e reproduz o turno gravado; Enter vazio usa o prompt gravado.

**Critérios de aceitação:**
- [ ] Digitação, backspace e cursor funcionam; composer bloqueado enquanto `turn !== "ocioso"`
- [ ] `Esc` com turno em voo → `cancel()` → `stopReason: "cancelled"` marcado no transcript, composer libera
- [ ] Sem raw mode, o Composer some e dá lugar a `modo não-interativo — reproduzindo sem teclado`, sem lançar
- [ ] Ao esgotar os turnos do roteiro, nota de fim e a UI segue viva

**Verificação:**
- [ ] `npm run m7-replay` dirigido por Enter, turno a turno
- [ ] `npm run m7-replay | cat` continua exit 0
- [ ] `npm run m7 -- --replay src/m7-tui/fixtures/turno-minimo.jsonl --speed 2` acelera de fato

**Dependências:** T4 · **Escopo:** S (2 arquivos)

**Arquivos:** `src/m7-tui/ui/Composer.tsx`, `src/m7-tui/ui/App.tsx`

---

### ✅ Checkpoint 2 — Demo offline navegável
- [ ] `npm run m7-replay` dirigível por teclado; `| cat` limpo com exit 0
- [ ] `npm test` verde · `npm run typecheck` limpo
- [ ] Redimensionar o terminal não corrompe o frame vivo (RNF6, teste manual)

---

### T6 — `commands.ts` ★ + `CommandPalette`: autocomplete de slash commands

**Descrição:** o desafio do módulo, e o ponto didático central: a lista vem de
`available_commands_update`, **nunca hardcodada**. `filterCommands` é puro; a palette só desenha.

**Critérios de aceitação:**
- [ ] Ranking prefixo exato > prefixo case-insensitive > substring, empate alfabético
- [ ] Comandos locais (`/agent`, `/mode`, `/cancel`, `/clear`, `/logs`, `/thoughts`, `/help`, `/quit`) coexistem com os do agente, com badge `local` vs `agente`; **em colisão, o local vence**
- [ ] Lista de agente vazia → só locais, com a nota `este agente não anunciou comandos`
- [ ] `input.hint` (e o hint próprio dos locais que aceitam argumento) exibido como placeholder
- [ ] `/` sozinho abre com a lista completa; `↑`/`↓` navegam, `Tab` completa sem enviar, `Enter` completa ou envia, `Esc` fecha sem limpar o input
- [ ] No envio, o texto vai **cru** como content block de texto
- [ ] 100% de ramos em `commands.ts`; zero import de React/Ink

**Verificação:**
- [ ] `npm test` verde com cobertura de ramos
- [ ] `npm run m7-replay` → `/` abre a palette com os comandos vindos da fixture rica
- [ ] fixture mínima mostra só os locais + a nota

**Dependências:** T5 · **Escopo:** M (3 arquivos)

**Arquivos:** `src/m7-tui/commands.ts`, `src/m7-tui/commands.test.ts`, `src/m7-tui/ui/CommandPalette.tsx`

---

### T7 — `permissions.ts` ★ + `PermissionModal` + `--policy`

**Descrição:** o decorator `withPolicy(source, policy)` de DD5 — uma `SessionSource` envolvendo
a outra, testável com uma source falsa, sem React nem processo filho. O modal renderiza
`ctx.params.toolCall` e as `options` recebidas, com fila FIFO e `1 de N`. A política é local ao
módulo e enxuta (~40 linhas): nada de importar `src/m4-permissions/policy.ts`.

**Critérios de aceitação:**
- [ ] `perguntar` repassa o evento intocado; `permissiva` responde `allow_*` sem repassar e emite `note`; `restritiva` permite `read`/`search`/`think`/`fetch` e recusa `execute`/`delete`/`move`
- [ ] Agente que não oferece opção compatível → erro descrito com as opções ofertadas; **nunca** opção inventada
- [ ] Modal: teclas `1..n` selecionam direto, `↑`/`↓`+`Enter` também, `Esc` responde `{ outcome: { outcome: "cancelled" } }`
- [ ] Política automática registra a decisão e a regra que casou como item de sistema no transcript — **inclusive no replay**
- [ ] Sem timeout: o agente fica bloqueado esperando (é o que se quer demonstrar)
- [ ] 100% de ramos em `permissions.ts`

**Verificação:**
- [ ] `npm test` verde com cobertura de ramos
- [ ] `npm run m7-replay` abre o modal no ponto da fixture
- [ ] `npm run m7 -- --replay src/m7-tui/fixtures/turno-rico.jsonl --policy permissiva` resolve sem modal e registra a nota

**Dependências:** T5 · **Escopo:** M (3 arquivos)

**Arquivos:** `src/m7-tui/permissions.ts`, `src/m7-tui/permissions.test.ts`, `src/m7-tui/ui/PermissionModal.tsx`

---

### ✅ Checkpoint 3 — Demo completa sem agente nenhum
- [ ] `npm run m7-replay` exercita transcript, palette, modal e status bar de ponta a ponta
- [ ] `npm test` verde; 100% de ramos nos **quatro** alvos puros
- [ ] `wc -l` do runtime ainda dentro do orçamento (~950)
- [ ] Revisão humana antes de entrar no agente real

---

### T8 — `agents.ts` + `connect.ts`: subir e apertar a mão de um agente real

**Descrição:** mapa `AGENTS` local ao módulo (convenção do repo, sem importar do M2), parse de
flags, spawn com `stdio: ["pipe","pipe","pipe"]` (RF8 — `inherit` destruiria o frame),
`initialize` + `authenticate` seguindo o padrão de `src/m6-orchestrator/runtime.ts:72-107`, ring
buffer de 200 linhas de stderr e `SourceInfo` para a barra.

**Critérios de aceitação:**
- [ ] `npm run m7 -- claude` conecta e a barra mostra protocolo, `agentInfo.name` e capabilities anunciadas; idem `codex` e `opencode`
- [ ] Falha de spawn/auth é erro claro com a mensagem `install`, e despeja as últimas linhas do ring buffer no stderr real
- [ ] stderr do agente **nunca** aparece na tela principal
- [ ] Sem TTY com agente real → erro imediato e explicado

**Verificação:**
- [ ] `npm run m7 -- claude` e `npm run m7 -- opencode` conectam
- [ ] `npm run m7 -- inexistente` mostra o uso e sai 1
- [ ] `pgrep -f acp` vazio depois de sair

**Dependências:** T7 · **Escopo:** M (2 arquivos)

**Arquivos:** `src/m7-tui/agents.ts`, `src/m7-tui/connect.ts`

---

### T9 — `session.ts`: o loop contínuo e a ponte de permissão

**Descrição:** a `SessionSource` real de DD1 — `connect(stream)` (não `connectWith`, que fecharia
a conexão quando a operação resolvesse), sessão criada antes do render, e o loop
`for(;;) emit(await nextUpdate())` rodando **desde o start**, que é o que captura
`available_commands_update` chegando antes do primeiro prompt. O handler de
`session/request_permission` devolve uma promise que a UI resolve.

**Critérios de aceitação:**
- [ ] Turno real completo contra `claude`: streaming, thoughts, tool calls com spinner, plano e usage aparecem nas classes visuais certas
- [ ] `available_commands_update` chegado **antes** do primeiro prompt já popula a palette
- [ ] Permissão real abre o modal com as `options` do agente e o agente segue após a resposta
- [ ] `Esc` no meio do turno → `session/cancel` → `stopReason: "cancelled"`, TUI segue utilizável para o próximo prompt
- [ ] `opencode` roda na mesma tela com degradação **nomeada** (nota de ausência), sem painel vazio nem crash

**Verificação:**
- [ ] `npm run m7 -- claude` com prompt que force tool call + permissão
- [ ] `npm run m7 -- opencode` com o mesmo prompt
- [ ] `npm test` e `npm run typecheck` continuam verdes

**Dependências:** T8 · **Escopo:** M (1 arquivo denso)

**Arquivos:** `src/m7-tui/session.ts`

---

### ✅ Checkpoint 4 — Agente real de ponta a ponta
- [ ] Passos 3, 4 e 6 da verificação manual do spec executados e reportados
- [ ] Diferenças entre `claude` e `opencode` aparecem como degradação nomeada
- [ ] Nenhum processo órfão: `pgrep -f acp` vazio após cada execução

---

### T10 — Saída, cancelamento e diagnóstico (DD9 + RF7 + RF8)

**Descrição:** o Ctrl+C é nosso — com turno em voo, 1º toque cancela e 2º em 2 s encerra;
ocioso, 1º avisa e 2º sai; `Ctrl+D` sai sempre. Toda saída arma
`setTimeout(() => process.exit(1), 2000).unref()`. Painel de stderr colapsável por `/logs` ou
`Ctrl+O`. Precedência do `Esc`: **modal > palette > turno em voo**.

**Critérios de aceitação:**
- [ ] Ctrl+C duplo encerra; toque único com turno em voo manda `session/cancel` antes (regra `Never` do spec)
- [ ] `/quit` fecha conexão, mata o filho e restaura o terminal
- [ ] Trava dura mata o processo se `close()`/`kill()` não completarem em 2 s
- [ ] `Ctrl+O` mostra o ring buffer; saída por erro despeja as últimas 20 linhas no stderr real
- [ ] Precedência do `Esc` conferida nos três estados

**Verificação:**
- [ ] `npm run m7 -- claude` + Ctrl+C duplo, depois `pgrep -f acp` vazio (RNF7)
- [ ] `/quit` no meio de um turno encerra limpo
- [ ] matar o agente por fora produz saída explicada, com as últimas linhas do stderr

**Dependências:** T9 · **Escopo:** M (2-3 arquivos)

**Arquivos:** `src/m7-tui/ui/App.tsx`, `src/m7-tui/main.tsx`, `src/m7-tui/ui/TranscriptView.tsx` (painel de logs)

---

### T11 — `/clear`, `/mode` e `/agent`: sessão ≠ conexão ≠ processo

**Descrição:** `ui/useSourceLifecycle.ts` concentra subscribe, troca de source e **token de
geração** (DD8): eventos de source morta chegam com geração velha e são descartados. `/clear`
faz `dispose()` + `buildSession().start()` mantendo processo e conexão vivos (DD13). `/mode` usa
`ActiveSession.modes` (DD14). `/thoughts` e `/help` entram junto.

**Critérios de aceitação:**
- [ ] `/clear`: tokens voltam a zero, `availableCommands` são repovoadas, o **mesmo** processo continua vivo (o PID em `pgrep` não muda)
- [ ] `/mode` sem argumento lista os modos anunciados; `/mode <id>` manda `session/set_mode`; agente sem modos responde `este agente não anunciou modos de sessão`
- [ ] `/agent <nome>`: fecha a anterior (garantindo o `kill`), marca o corte no transcript sem limpá-lo, e falha de spawn/auth **não é fatal** — vira item de sistema com a mensagem `install`
- [ ] Permissão pendente em `/clear` ou `/agent` é respondida `cancelled` antes de descartar a source
- [ ] Evento com geração velha é descartado (transcript não corrompe, sem processo órfão)
- [ ] No replay, `/clear` rebobina o roteiro
- [ ] `/thoughts on|off` altera como os **próximos** pensamentos fecham (retroativo é impossível sob `<Static>`)

**Verificação:**
- [ ] `npm run m7 -- claude` → `/clear` → `/mode` → `/agent opencode` na mesma sessão (passos 5 e 7 do spec)
- [ ] `pgrep -f acp` vazio ao final
- [ ] `npm run m7-replay` → `/clear` reassiste a demo

**Dependências:** T10 · **Escopo:** M (3 arquivos)

**Arquivos:** `src/m7-tui/ui/useSourceLifecycle.ts`, `src/m7-tui/ui/App.tsx`, `src/m7-tui/session.ts`

---

### T12 — `--record`: gravar uma sessão real como fixture

**Descrição:** um `ClientEvent` por linha no formato de DD6, com `dt` relativo, **sanitizado na
escrita** (troca `$HOME` e o `cwd` por `~/workspace`) — fixture suja nunca chega a existir em
disco. Continua gravando através de `/agent` e `/clear`, com nota marcando o corte.

**Critérios de aceitação:**
- [ ] `npm run m7 -- claude --record /tmp/sessao.jsonl` produz arquivo que `parseRecordedLine` aceita linha a linha
- [ ] O arquivo gravado reproduz em `--replay` e rende o mesmo transcript
- [ ] Nenhum caminho pessoal no arquivo gravado
- [ ] Se a gravação sair boa, regravar `turno-rico.jsonl` e revisar antes de versionar (DD11 permite, não exige)

**Verificação:**
- [ ] gravar → `npm run m7 -- --replay /tmp/sessao.jsonl` reproduz
- [ ] `grep -c "$HOME" /tmp/sessao.jsonl` = 0

**Dependências:** T11 · **Escopo:** S (1 arquivo)

**Arquivos:** `src/m7-tui/replay.ts`

---

### T13 — Documentação: módulo, índice, navegação e as correções do README (DD12)

**Descrição:** `techtalk/modulo-7-tui-interface-de-terminal.md` no esqueleto padrão (~22 linhas,
como os outros seis), índice com 90 min, navegação de M6 e capstone, e a limpeza do README —
que hoje promete `npm run block2/3/4` e `src/run-client.ts`, **que não existem** (F9).

**Critérios de aceitação:**
- [ ] `techtalk/modulo-7-*.md` com Outcome → Conceito → Demo → Prática guiada (40 min) → Desafio com critério de "pronto" → Checkpoint **em prosa** (nenhum módulo do repo tem questões escritas)
- [ ] `techtalk/index.md`: linha do M7 com 90 min + progressão de scaffolding mencionando apresentação
- [ ] `modulo-6-*.md`: rodapé `Capstone →` vira `Módulo 7 →`; `capstone-*.md`: `← Módulo 6` vira `← Módulo 7` + **uma linha** reconciliando "sem UI gráfica" com a existência do M7
- [ ] `README.md`: sai a tabela de "Blocos", sai `src/run-client.ts`, "workshop de 4h" vira ~9,5 h + capstone, a nota sobre a API do SDK passa a dizer que os módulos usam os builders, entra `m7-tui` com atalhos e o requisito de **Node 22+**
- [ ] Nenhum arquivo de `src/m1-*`…`src/m6-*` tocado

**Verificação:**
- [ ] `grep -rn "block2\|block3\|block4\|run-client\|4h" README.md` vazio
- [ ] leitura dos rodapés de navegação de M6 e capstone

**Dependências:** T12 · **Escopo:** M (5 arquivos de markdown)

**Arquivos:** `techtalk/modulo-7-tui-interface-de-terminal.md`, `techtalk/index.md`, `techtalk/modulo-6-orquestracao-multi-agente.md`, `techtalk/capstone-orquestrador-de-pipeline.md`, `README.md`

---

### ✅ Checkpoint final — Success Criteria do spec
- [ ] `npm run typecheck` limpo · `npm test` verde com 100% de ramos nos quatro alvos puros
- [ ] `npm run m7-replay` e `npm run m7-replay | cat` (exit 0, sem ANSI)
- [ ] `npm run m7 -- claude` e `npm run m7 -- opencode`; `/agent`, `/clear`, `/mode`, `Esc`, `Ctrl+C`, `/quit`
- [ ] `wc -l` runtime ≤ 1500 · nenhum arquivo > 180 linhas
- [ ] `git diff package.json` = exatamente 3 dependências
- [ ] `pgrep -f acp` vazio · fixtures revisadas à mão contra segredo/caminho pessoal
- [ ] Checklist de "Success Criteria" do spec percorrido item a item

---

## Riscos e mitigações

| Risco | Impacto | Mitigação |
|---|---|---|
| `<Static>` duplicar/redesenhar item se o prefixo fechado não for monotônico | Alto — corrompe o scrollback da demo | Teste de monotonicidade em T2 (antes de existir UI) + verificação visual em T4 |
| Ink 7 + React 19 + `tsx` sob `"type":"module"` e `moduleResolution: bundler` | Alto — bloqueia tudo | T4 cedo no plano; fallback conhecido: `jsxImportSource` explícito no tsconfig |
| `session.ts`/`App.tsx` estourarem 180 linhas | Médio — viola RNF5 | Split preventivo já planejado (`connect.ts`, `ui/useSourceLifecycle.ts`); `wc -l` em todo checkpoint |
| Loop contínuo + `dispose()` em `/clear`/`/agent` gerar evento órfão | Médio — transcript corrompido | Token de geração (T11) + `close()` encerrando o loop; teste manual de troca a quente |
| Permissão pendente ao trocar de agente deixar o agente bloqueado | Médio | Responder `cancelled` antes de descartar a source (critério explícito em T11) |
| Fixtures sintéticas divergirem do que o agente real emite | Médio — material didático mentiria | T9 valida as mesmas classes contra `claude` e `opencode`; `--record` (T12) permite regravar |
| `npm test` com glob sem arquivo casando falha antes de T2 | Baixo | O script `test` entra em T1 mas só é exercido a partir de T2 |
| Turno real consumir quota/tempo nos checkpoints 4 e 5 | Baixo | Prompts curtos e dirigidos (uma leitura + uma execução) para forçar tool call e permissão |

## Paralelização

Depois de T1, os três módulos puros (`transcript.ts`, `commands.ts`, `permissions.ts`) e o
parser do replay são independentes entre si — dá para distribuí-los entre agentes/sessões. Da
T4 em diante a cadeia é sequencial: cada tarefa depende da tela montada pela anterior.

## Verificação end-to-end (roteiro único, ao final)

```bash
npm run typecheck && npm test
npm run m7-replay                                   # UI completa, sem agente
npm run m7-replay | cat; echo $?                    # sem ANSI, exit 0
npm run m7 -- --replay src/m7-tui/fixtures/turno-minimo.jsonl   # degradação nomeada
npm run m7 -- claude                                # turno real: /, Esc, permissão, /clear, /mode
npm run m7 -- opencode                              # mesma tela, outro agente
# dentro da TUI: /agent opencode → /quit
pgrep -f acp                                        # precisa sair vazio
find src/m7-tui -name '*.ts*' ! -name '*.test.ts' | xargs wc -l | tail -1   # ≤ 1500
```
