# Spec: Módulo 7 — TUI multi-agente como cliente ACP

> Change: `C-0001-m7-tui-client-acp`
> Status: refinado — aguardando aprovação humana
> Data: 2026-07-24 · refinado em 2026-07-24

---

## Premissas assumidas

Antes de qualquer código, estas são as suposições em vigor. **Corrija agora ou elas viram verdade no plano.**

1. **O exemplo é o fecho do workshop**, não um substituto do capstone. A progressão vira: protocolo cru (M1) → SDK (M2) → consumo (M3) → autoridade (M4) → composição (M5) → orquestração (M6) → **apresentação (M7)**.
2. **Um agente conectado por vez.** Múltiplos agentes simultâneos em split-screen é M6, não M7. Trocar de agente derruba o processo atual e sobe outro.
3. **Módulos são autocontidos.** `m3`, `m4` e `m5` duplicam o próprio mapa `AGENTS` em vez de importar de `m2` (`src/m3-reducer/main.ts:12`, `src/m4-permissions/main.ts:11`, `src/m5-context/main.ts:9`). O M7 segue a mesma convenção: nada de `import` cruzando pastas de módulo — inclusive a política de permissão, que é reescrita enxuta em vez de importar `src/m4-permissions/policy.ts`.
4. **A TUI não anuncia `fs` capabilities.** `clientCapabilities.fs` fica `false`, como em M3 e M6 — o agente usa as próprias ferramentas e a TUI mostra o resultado. Implementar `fs/*` de verdade é escopo do M4 e ficaria redundante.
5. **Protocolo estável.** Mesma versão que os outros módulos usam (`acp.PROTOCOL_VERSION`), com os builders do SDK 1.3+ — mas com `connect(stream)`, não `connectWith(...)`, pelo motivo em DD1.
6. **Node 22+ é requisito novo do M7** (Ink 7 exige `engines: node >=22`). O ambiente de dev roda 24.14.1; o README hoje promete "Node 18+" e precisa de nota.
7. **Textos de interface em pt-BR**, como em todo o repo.

### Fatos verificados durante o refino

Estes não são suposições — foram conferidos no SDK instalado e na documentação do Ink 7, e cada um moveu um requisito:

| # | Fato | Fonte | Consequência |
|---|---|---|---|
| F1 | `ContentChunk` tem `messageId`; chunks da mesma mensagem compartilham o valor e a troca indica mensagem nova | `dist/schema/types.gen.d.ts:3494` | fronteira de item do transcript (DD3) |
| F2 | `connectWith(stream, op)` fecha a conexão quando `op` resolve | `dist/acp.d.ts:710` | o padrão dos outros seis módulos não serve para UI de vida longa (DD1) |
| F3 | `ActiveSession.nextUpdate()` é pull-based sobre fila interna | `dist/acp.d.ts:342` | ponte para o React exige loop contínuo, não só durante o turno (DD1) |
| F4 | `render()` tem `interactive`, que cai para `false` quando `stdout.isTTY` é falsy ou em CI: sem ANSI de erase, sem cursor, sem resize, só o frame final no unmount | Ink 7 `RenderOptions` | RNF3 não precisa de renderer alternativo (DD7) |
| F5 | `useInput`/`setRawMode` **lançam** sem TTY; existe `isRawModeSupported` em `useStdin()` | Ink 7 `useStdin` | o Composer derruba `m7-replay \| cat` se não for guardado (DD7) |
| F6 | `exitOnCtrlC` é `true` por padrão e, ligado, **o Ctrl+C nem chega aos handlers** | Ink 7 `useInput` | RF7 exige desligá-lo e assumir a saída (DD9) |
| F7 | `patchConsole` é `true` por padrão: o Ink intercepta `console.log` e o imprime acima do frame sem corromper | Ink 7 `RenderOptions` | "console.log corrompe o frame" era falso — convenção reescrita |
| F8 | `alternateScreen` é opção nativa de `render()` | Ink 7 `RenderOptions` | a Open Question 1 custa 2 linhas, não um subsistema |
| F9 | O README documenta `npm run block2/3/4` e `src/run-client.ts` — nada disso existe no repo | `README.md` | correção entra no escopo (DD12) |

---

## Objective

Construir `src/m7-tui/` — uma aplicação de terminal interativa que atua como **cliente ACP** e prova a tese central do techtalk pelo ângulo da experiência: *o stream de `session/update` é uma view-model completa; qualquer interface pode ser derivada dela sem que o protocolo mude*.

**Usuário:** o participante do workshop, programador sênior TypeScript, que já viu o reducer do M3 imprimir linhas soltas em `console.log` e agora vê o mesmo reducer virar interface viva.

**Sucesso é:** rodar `npm run m7 -- claude`, digitar uma pergunta, e ver — ao mesmo tempo e visualmente separados — a mensagem do agente streamando, o pensamento dele em segundo plano, tool calls girando com spinner e mudando de ícone ao completar, um modal pedindo permissão, e uma barra de status contando tokens. Depois rodar `npm run m7 -- opencode` e ver a mesma interface degradar graciosamente onde aquele agente não emite os mesmos updates.

### Histórias de usuário

| # | Como participante, quero… | Para… |
|---|---|---|
| U1 | digitar um prompt e ver a resposta chegar em streaming | entender que `agent_message_chunk` é incremental, não uma resposta única |
| U2 | distinguir num relance mensagem, pensamento, tool call e plano | internalizar que `session/update` é uma união discriminada com semânticas distintas |
| U3 | ver spinner e transição de ícone numa tool call | perceber o ciclo `pending → in_progress → completed/failed` como máquina de estados |
| U4 | digitar `/` e receber autocomplete dos comandos do agente | descobrir que slash commands vêm de `available_commands_update`, não de código meu |
| U5 | responder um pedido de permissão num modal | ver que `session/request_permission` é um request **do agente para mim**, bidirecional |
| U6 | apertar `Esc` no meio do turno | ver `session/cancel` produzir `stopReason: "cancelled"` sem quebrar nada |
| U7 | trocar de agente e repetir tudo na mesma tela | comprovar a neutralidade do protocolo na prática |
| U8 | rodar em modo replay sem agente instalado | estudar a UI (e assistir a demo) sem depender de rede ou autenticação |

---

## Decisões de design

Cada uma foi tomada explicitamente no refino, com a alternativa rejeitada registrada. São elas que o plano implementa.

### DD1 — Ciclo de vida: `connect()` + loop contínuo, Ink é dono

`main.tsx` faz spawn, handshake e `session/new` **antes** de renderizar, monta a `SessionSource` e a passa por props. O loop de leitura roda desde `start()`, não só durante o turno — é por isso que `available_commands_update`, que chega antes do primeiro prompt, é capturado.

```ts
const conn = acp.client({ name: "m7-tui" }).onRequest(requestPermission, bridge).connect(stream);
const active = await conn.agent.buildSession(cwd).start();
void (async () => { for (;;) emit(await active.nextUpdate()); })();
```

*Rejeitado:* `connectWith` com deferred de saída (inverte o controle, aninha o `render` no callback); `onNotification` cru (abandona o `ActiveSession` que o M3 ensinou e cria duas fontes de verdade para o `stopReason`).

### DD2 — `SessionSource`: canal único, união discriminada, `respond` no evento

Agente real e replay implementam a mesma interface. A permissão — que é request/response, não update — viaja como evento carregando a própria função de resposta: no agente real ela resolve a promise pendurada do handler; no replay apenas avança o roteiro. **O modal não sabe qual dos dois está rodando**, e é isso que faz o RF10 se sustentar.

```ts
export type ClientEvent =
  | { kind: "update"; update: SessionUpdate }
  | { kind: "stop"; stopReason: StopReason }
  | { kind: "permission"; id: string; params: RequestPermissionRequest; respond: (o: Outcome) => void }
  | { kind: "note"; text: string }
  | { kind: "stderr"; line: string }
  | { kind: "fatal"; message: string };

export type SessionSource = {
  subscribe(cb: (e: ClientEvent) => void): () => void;
  prompt(text: string): void;
  cancel(): void;
  newSession(): Promise<void>;   // /clear — DD13
  setMode(modeId: string): Promise<void>;  // /mode — DD14
  close(): Promise<void>;
  readonly info: SourceInfo; // agente, protocolo, agentInfo, capabilities, modos anunciados
};
```

*Rejeitado:* callbacks separados por classe (espalha quatro assinaturas para o replay imitar); fila de permissão fora da fonte (dois canais de sincronização).

### DD3 — Fronteira de item: `messageId` quando houver, alternância como fallback

- item aberto do mesmo kind, `messageId` presente e **igual** → concatena
- `messageId` presente e **diferente** → fecha o aberto, abre item novo
- `messageId` **ausente** → concatena (degradação para agente que não popula o campo)
- chegou item de outro kind → fecha o aberto

Consequência que os testes fixam: `tool_call` no meio de uma resposta fecha a mensagem, e o chunk seguinte abre uma **nova** mensagem *depois* da tool call — a ordem real do turno fica preservada no transcript.

*Rejeitado:* só alternância (colapsa duas respostas distintas num balão e deixa `messageId` sem uso no material); só `messageId` (agente que não emite gera transcript picotado, um item por chunk).

### DD4 — `<Static>` com barreira de prefixo

`<Static>` é append-only e imutável: item emitido nunca é redesenhado. Um item só migra para lá quando **ele e todos os anteriores** estão terminais — uma tool call `in_progress` segura a barreira, então nada abaixo dela congela cedo e o spinner nunca fica preso na tela.

```
FECHADO (Static, imutável)      VIVO (redesenha a cada frame)
  ❯ explique o reducer            ⠼ ⚡ npm test        ← segura a barreira
  💭 pensou 14 linhas             🤖 rodando os testes█
  🤖 O reducer do M3 é uma…
  ✔ 📖 Read reducer.ts
```

**Consequência aceita:** `Ctrl+T` (expandir pensamento retroativamente) é impossível e **sai da tabela de atalhos**. No lugar entra `/thoughts`, que alterna como os **próximos** pensamentos serão exibidos ao fechar.

*Rejeitado:* `<Static>` por turno (turno longo fica mais alto que o terminal e é truncado enquanto roda); sem `<Static>` (Ink descarta o que passa da altura, corrompendo o scrollback que a Open Question 1 quer preservar para a plateia).

### DD5 — Política via decorator `withPolicy(source, policy)`

Uma `SessionSource` envolve a outra: intercepta o evento de permissão, decide, chama `respond()` e reemite `{ kind: "note" }`, que o transcript vira item de sistema. Agente real e replay ganham o comportamento sem duplicar linha — `npm run m7-replay -- --policy permissiva` demonstra política automática **sem agente nenhum**. Testável com uma source falsa, sem React nem processo filho.

A política é local ao M7 e enxuta (~40 linhas): `perguntar` repassa para o modal; `permissiva` escolhe `allow_once`/`allow_always`; `restritiva` permite `read`/`search`/`think`/`fetch` e recusa o resto. Reafirma o modelo mental do M4 sem copiar as 101 linhas dele.

*Rejeitado:* decidir dentro de `session.ts` e `replay.ts` (mesma chamada nos dois, teste só alcançável com I/O); decidir no `App.tsx` (coloca autoridade de aplicação dentro do React).

### DD6 — Formato de gravação: envelope com `dt` relativo

Uma linha por `ClientEvent`, com o delta em ms desde o anterior. Tempo **relativo** é o que mantém o arquivo escrevível à mão — e as fixtures nascem assim (DD11).

```jsonl
{"dt":0,"kind":"prompt","text":"explique o reducer"}
{"dt":45,"kind":"update","update":{"sessionUpdate":"agent_thought_chunk","content":{"type":"text","text":"Vou"}}}
{"dt":1200,"kind":"permission","params":{"toolCall":{…},"options":[…]}}
{"dt":80,"kind":"stop","stopReason":"end_turn"}
```

Na reprodução, `dt` é aplicado com **cap de 400 ms** (pausa de rede não arrasta a demo) e `--speed <n>` acelera para apresentação ao vivo. O `--record` **sanitiza na escrita**, trocando `$HOME` e o `cwd` por `~/workspace` — fixture suja nunca chega a existir em disco.

*Rejeitado:* só `SessionUpdate` por linha (permissão e stop não são updates, exigiriam convenção fora do protocolo e o RF10 cairia); timestamp absoluto ISO (fixture à mão exigiria relógio coerente linha a linha).

### DD7 — Ambiente sem TTY: guarda + autoplay, não renderer alternativo

Por F4, o Ink já desliga ANSI sozinho. Por F5, o Composer precisa ser guardado:

```tsx
const { isRawModeSupported } = useStdin();
isRawModeSupported ? <Composer … /> : <Text dimColor>modo não-interativo — reproduzindo sem teclado</Text>
```

Sem teclado, o replay toca em **autoplay** até o fim e desmonta — o Ink escreve o frame final limpo e o processo sai com 0. Sem TTY com agente real é erro claro e imediato: não existe como digitar prompt. Custo total ~15 linhas, contra ~150 de um renderer paralelo.

*Rejeitado:* renderer linear próprio (duplica o caminho de saída); remover o RNF3 (perde a captura da demo para o material escrito).

### DD8 — Troca de agente: factory + token de geração

`main.tsx` passa `createSource(nome)` em vez de uma source pronta; o `App` guarda a atual em estado. `/agent <nome>` faz `await close()` da anterior (garantindo o `kill`), incrementa o contador de geração e monta a nova. **Eventos atrasados da source morta chegam com geração velha e são descartados** — é o que evita transcript corrompido e processo órfão. O transcript não é limpo: um item de sistema marca o corte.

Falha de spawn ou de auth ao trocar **não é fatal** — vira item de sistema com a mensagem `install`, e a aplicação segue sem sessão até um `/agent` bem-sucedido.

*Rejeitado:* troca só por linha de comando (perde a comparação na mesma tela, que é o momento mais forte da demo); `/agent` apenas com transcript vazio (mesma perda, sem a economia).

### DD9 — Ctrl+C nosso, com trava dura

`exitOnCtrlC: false`. Com turno em voo: 1º toque manda `session/cancel`, 2º em até 2 s encerra. Ocioso: 1º avisa, 2º sai. `Ctrl+D` sai sempre, direto. Contra o risco de travar assumido junto com o controle, **toda saída arma `setTimeout(() => process.exit(1), 2000).unref()`**: se `close()`/`kill()` não completarem, o processo morre mesmo assim.

Precedência do `Esc`: **modal > palette > turno em voo**. Sem nada disso, `Esc` não faz nada.

*Rejeitado:* deixar `exitOnCtrlC: true` (Ctrl+C mataria o turno sem dar tempo ao `session/cancel`, violando um `Never` do spec); toque único que já encerra (perde o cancelar-sem-sair).

### DD10 — Degradação: duas fontes, dois tratamentos

O `Always` original dizia "degradar por capability anunciada", mas **não existe capability para thoughts, plan, usage ou commands**. São duas coisas:

| Fonte | O que é | Tratamento |
|---|---|---|
| **Anunciado** no `initialize` | `loadSession`, `promptCapabilities`, `mcpCapabilities` | fato exibido na barra de status desde a conexão |
| **Observado** no stream | thought, plan, usage, available_commands | governa a presença do painel: sem dado, sem painel — nunca moldura vazia |

Ao fim do primeiro turno, **um único** item de sistema nomeia o que não veio: `ℹ este agente não emitiu pensamento, plano nem uso de tokens neste turno`.

*Rejeitado:* `/caps` comparativo (didaticamente forte, ~40 linhas fora do orçamento); ausência em silêncio (a diferença entre agentes viraria narração do instrutor).

### DD11 — Fixtures escritas à mão, com nome honesto

As duas fixtures versionadas são escritas à mão como parte da implementação. `--record` existe e funciona, mas **não é pré-requisito da entrega** — do contrário `npm run m7-replay` (critério de sucesso) e `parseRecordedLine` (alvo de cobertura) ficariam reféns de um `claude` autenticado no momento de implementar. Fixture curada também não carrega ruído nem caminho pessoal por construção. Havendo acesso a agente real, `--record` regrava a rica e substitui.

Como são sintéticas, **os nomes não citam agente**: `turno-rico.jsonl` e `turno-minimo.jsonl`. Nomeá-las `claude-*`/`opencode-*` afirmaria uma procedência que elas não têm, e material didático não deve ensinar algo falso sobre si mesmo. A primeira linha de cada uma é um `{kind:"note"}` declarando `fixture sintética — escrita à mão`, que a UI exibe como item de sistema.

### DD12 — README corrigido junto

Por F9, o arquivo que o participante abre primeiro promete comandos que quebram. O M7 remove a tabela de "Blocos" e a menção a `src/run-client.ts`, corrige a nota sobre a API do SDK (diz que o código usa as classes deprecadas, quando os módulos já usam os builders), corrige "workshop de 4h" (o índice já soma 8h hoje; com o M7 vai a ~9,5h + capstone), além de adicionar o que o M7 exige.

### DD13 — `/clear` abre sessão nova, sem derrubar processo nem conexão

`/clear` não limpa só a tela: faz `dispose()` da `ActiveSession` e um `buildSession().start()` novo **mantendo o processo do agente e a conexão ACP vivos**. O contexto acumulado no agente é descartado, o contador de tokens volta a zero e as `availableCommands` são repovoadas pela nova sessão.

Custa ~15 linhas em vez das 3 de "fechar tudo e respawnar", e a diferença é o ponto: torna visível na prática que **sessão ≠ conexão ≠ processo**, que é exatamente o que o M2 ensinou. No replay, `newSession()` rebobina o roteiro para o início — o que também dá ao participante uma forma de reassistir a demo sem sair.

### DD14 — `/mode` troca o modo de sessão

`ActiveSession.modes` (`acp.d.ts:319`) já entrega o `SessionModeState` vindo do `session/new`, então a lista de modos disponíveis chega sem request extra. `/mode` sem argumento lista; `/mode <id>` manda `session/set_mode`. `current_mode_update` continua atualizando a barra de status. Agente que não anuncia modos responde `este agente não anunciou modos de sessão` — degradação nomeada, conforme DD10. ~25 linhas.

---

## Requisitos funcionais

**RF1 — Multi-agente intercambiável.**
`claude`, `codex` e `opencode` via `npm run m7 -- <agente>`. Mapa `AGENTS` local ao módulo, com `install` acionável em caso de falha de spawn. Troca em runtime por `/agent <nome>` conforme DD8: encerra a conexão atual, sobe a nova, e **marca visualmente no transcript que a sessão anterior terminou** (histórico não migra entre processos — `session/load` depende da capability `loadSession`, que nem todo agente anuncia).

**RF2 — Chat multi-turno.**
Input → `session/prompt` → streaming → input de novo, tudo na mesma `ActiveSession`. Enquanto um turno está em voo, o composer fica bloqueado com indicação clara. O transcript acumula todos os turnos da sessão.

**RF3 — Distinção visual das classes de update.**

| Classe | Origem | Tratamento visual |
|---|---|---|
| Mensagem | `agent_message_chunk` | corpo principal, cor normal, prefixo `🤖`, streaming caractere a caractere |
| Pensamento | `agent_thought_chunk` | `dimColor` + itálico, prefixo `💭`; **vivo streama expandido, colapsa para linha-resumo com contador ao fechar** (DD4) |
| Tool call | `tool_call` / `tool_call_update` | bloco com borda, ícone por `ToolKind`, spinner animado enquanto `in_progress`, ícone final `✔`/`✖`, lista de `locations` |
| Plano | `plan` | checklist `○ ◐ ●` com contador `n/total` |
| Usuário | input local | prefixo `❯`, cor de destaque |
| Sistema | eventos do cliente e `{kind:"note"}` | `dimColor`, ex.: "sessão encerrada", "agente trocado", decisão de permissão aplicada, nota de degradação |

**RF4 — Ícones animados e spinners.**
Hook próprio `useSpinner(active)` a ~80 ms/frame (`⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏`). O spinner só anima enquanto há trabalho em voo — nada de timer rodando com a UI ociosa. Transições de estado de tool call têm ícone distinto por `ToolKind` (`read 📖`, `edit ✏️`, `execute ⚡`, `search 🔍`, `fetch 🌐`, `think 🧠`, `delete 🗑️`, `move 📦`, `switch_mode 🔀`, `other 🔧`).

**RF5 — Autocomplete de slash commands.** *(requisito de primeira classe)*
- Dispara quando o input **começa** com `/` e a palette filtra a cada tecla.
- Fonte primária: `state.availableCommands`, populado por `available_commands_update` — **proibido hardcodar a lista do agente**. É o ponto didático central deste requisito.
- Fonte secundária: comandos locais do cliente (`/agent`, `/mode`, `/cancel`, `/clear`, `/logs`, `/thoughts`, `/help`, `/quit`), renderizados com marcador visual distinto (badge `local` vs `agente`). **Em colisão de nome, o local vence** — o badge deixa a razão visível. Comandos locais que aceitam argumento (`/agent <nome>`, `/mode <id>`, `/thoughts on|off`) declaram o próprio hint, exibido igual ao `input.hint` dos comandos do agente.
- Ranking: prefixo exato > prefixo case-insensitive > substring. Empate resolvido alfabeticamente.
- Cada sugestão mostra `name`, `description` e, quando há `input`, o `input.hint` como placeholder do argumento.
- Teclas: `↑`/`↓` navegam, `Tab` completa o nome sem enviar, `Enter` completa se a palette está aberta e envia se já está completo, `Esc` fecha a palette sem limpar o input.
- Degradação: agente que nunca envia `available_commands_update` mostra só os locais, com nota `este agente não anunciou comandos`.
- No envio, o texto vai **cru** (`/plan refatorar o reducer`) como content block de texto no `session/prompt`, conforme a spec de slash commands.

**RF6 — Permissões interativas.**
Handler de `session/request_permission` faz ponte para o estado React via DD2: o request vira evento com `respond`, entra numa **fila FIFO** e a UI renderiza um modal com `ctx.params.toolCall` (título, kind, locations, diffs) e as `options` recebidas — nunca opções inventadas. Havendo mais de um pendente, o modal mostra `1 de N`.
- Teclas `1..n` selecionam direto; `↑`/`↓` + `Enter` também; `Esc` responde `{ outcome: { outcome: "cancelled" } }`.
- Flag `--policy perguntar|permissiva|restritiva` (padrão `perguntar`), aplicada pelo decorator de DD5. Com política automática, a decisão é resolvida sem modal e **registrada no transcript como item de sistema** com a regra que casou.
- Sem timeout: o agente fica bloqueado esperando, e isso é exatamente o que se quer demonstrar.

**RF7 — Cancelamento e saída.**
- `Esc` com turno em voo → `session/cancel` → aguarda o `stopReason: "cancelled"` chegar pelo stream → transcript marca o turno como cancelado e o composer libera.
- `Ctrl+C`, `Ctrl+D` e a trava dura de saída conforme DD9.
- `/quit`: encerra limpo — `connection.close()`, `child.kill()`, restaura o terminal. **Nenhum processo de agente órfão.**

**RF8 — stderr do agente fora da tela.**
`stdio: ["pipe", "pipe", "pipe"]` (os outros módulos usam `inherit`, que destruiria o frame). O stderr vira evento `{kind:"stderr"}` e vai para um ring buffer de 200 linhas, exibido num painel colapsável por `/logs` ou `Ctrl+O`. Falha de spawn continua sendo erro fatal com a mensagem `install`. **Em qualquer saída por erro, as últimas 20 linhas do ring buffer são despejadas no stderr real** — sem isso, `pipe` esconderia justamente a mensagem de auth que explica a falha.

**RF9 — Barra de status.**
Agente + versão de protocolo + `agentInfo.name`, capabilities anunciadas (DD10), `currentModeId` quando houver — alterável por `/mode` (DD14) —, `usage_update` (`used/size` + custo quando presente), estado do turno (`ocioso` / `pensando` / `executando ferramenta` / `aguardando permissão` / `cancelando`), e o atalho de ajuda.

**RF10 — Replay e gravação.**
- `--record <arquivo.jsonl>`: grava cada `ClientEvent` no formato de DD6, sanitizado, enquanto roda contra agente real.
- `--replay <arquivo.jsonl>`: reproduz uma gravação **sem subir agente nenhum**, com `dt` capado em 400 ms e `--speed <n>` opcional. Roda a UI inteira, inclusive o modal de permissão.
- **UX do replay:** o `.jsonl` marca início de turno com `{kind:"prompt",text}`. Enter com texto digitado mostra **o texto do usuário** e reproduz o turno gravado; Enter com input vazio usa o prompt gravado — o modo de apresentar, um Enter por turno. Nota de sistema no topo declara modo e arquivo; ao esgotar os turnos, nota de fim e a UI segue viva. Sem teclado (DD7), autoplay.
- Duas fixtures versionadas, escritas à mão e com nome neutro (DD11): `turno-rico.jsonl` (thoughts + plan + três tool calls de kinds distintos + permissão + usage) e `turno-minimo.jsonl` (dois turnos só de mensagens), para demonstrar degradação lado a lado.
- `/clear` durante o replay rebobina o roteiro (DD13), permitindo reassistir a demo sem sair.

### Requisitos não-funcionais

| # | Requisito | Verificação |
|---|---|---|
| RNF1 | Núcleo puro separado de I/O: `transcript.ts`, `commands.ts` e `permissions.ts` não importam React, Ink nem `node:child_process` | testes unitários rodam sem TTY |
| RNF2 | Degradação conforme DD10: anunciado na barra, observado governando painel, ausência nomeada uma vez — **nunca painel vazio** | fixture mínima não renderiza painel vazio e emite a nota |
| RNF3 | Ambiente hostil (sem TTY / `NO_COLOR` / `CI`): Composer guardado por `isRawModeSupported`, replay em autoplay, saída limpa | `npm run m7-replay \| cat` não emite lixo ANSI nem lança |
| RNF4 | Nenhuma dependência nova além de `ink`, `react` e `@types/react` | diff do `package.json` |
| RNF5 | Orçamento de complexidade: **≤ 1500 linhas de runtime** (testes fora da conta), **nenhum arquivo > 180 linhas**. Estimativa atual: ~1425 (com `/mode` e `/clear` de DD13/DD14) | `wc -l src/m7-tui/**` |
| RNF6 | Redimensionamento de terminal não corrompe o frame vivo (o que já foi para `<Static>` mantém a quebra antiga, como qualquer scrollback) | teste manual com `SIGWINCH` |
| RNF7 | Sem vazamento de processo: sair sempre mata o filho, inclusive por trava dura | `pgrep -f claude-agent-acp` vazio após `/quit` |

### Fora de escopo

Persistência de histórico em disco · transporte remoto (HTTP/WS) · mouse · temas configuráveis · split-screen multi-agente (é M6) · implementação real de `fs/*` (é M4) · MCP servers próprios (é M5) · renderização de markdown rico · scroll de transcript com viewport virtual · comando `/caps` comparativo · expansão retroativa de pensamento (impossível sob `<Static>`, DD4) · `session/load` e retomada de sessão anterior.

---

## Tech Stack

| Peça | Versão | Papel |
|---|---|---|
| `@agentclientprotocol/sdk` | `^1.3.0` (já instalado) | protocolo |
| `ink` | `^7.1.1` | renderer React para terminal (Flexbox/Yoga, `<Static>`, `useInput`) |
| `react` | `^19.2.0` | peer obrigatório do Ink 7 |
| `@types/react` | `^19.2.0` (dev) | tipagem — peer *opcional* do Ink |
| `tsx` | `^4.19.0` (já instalado) | executa `.tsx` direto, sem passo de build |
| `node:test` + `node:assert/strict` | nativo | testes, zero dependência |
| Node | **≥ 22** | exigência do Ink 7 (`engines`) |

**Decisões de dependência tomadas — e por quê:**

- **`react-devtools-core`** é peer *opcional* do Ink (`peerDependenciesMeta.optional: true`) → **não instalar**.
- **`ink-spinner`** → **rejeitado**. Um hook de 12 linhas evita `cli-spinners` no `package.json` e é mais didático.
- **`ink-text-input`** → **rejeitado**. Ele intercepta o teclado e brigaria com `Tab`/`↑`/`↓` do autocomplete. Composer próprio via `useInput` (~90 linhas) mantém controle total.
- **`ink-testing-library`** → **não instalar**. Os alvos de cobertura são todos puros e não precisam dela; a UI é verificada por replay e teste manual.

**Opções de `render()` fixadas:**

```ts
render(<App … />, {
  exitOnCtrlC: false,        // DD9 — o duplo toque é nosso
  incrementalRendering: true, // só redesenha linhas alteradas
  alternateScreen: altScreenFlag, // padrão false — preserva o scrollback para a plateia
  // patchConsole fica no default true, como rede de segurança
});
```

**Ajustes de configuração necessários:**

```jsonc
// tsconfig.json
{
  "compilerOptions": {
    "jsx": "react-jsx",        // + adicionar
    /* resto inalterado */
  },
  "include": ["src/**/*.ts", "src/**/*.tsx"]   // + .tsx
}
```

---

## Commands

```bash
# rodar contra agente real (padrão: claude)
npm run m7                 # equivale a: npm run m7 -- claude
npm run m7 -- codex
npm run m7 -- opencode

# política de permissão (padrão: perguntar)
npm run m7 -- claude --policy permissiva
npm run m7 -- claude --policy restritiva

# tela alternativa (padrão: inline, preserva scrollback)
npm run m7 -- claude --alt-screen

# gravar uma sessão para virar fixture (sanitiza na escrita)
npm run m7 -- claude --record src/m7-tui/fixtures/nova-sessao.jsonl

# demo determinística, sem agente instalado, sem rede, sem auth
npm run m7-replay
npm run m7 -- --replay src/m7-tui/fixtures/turno-minimo.jsonl --speed 2

# gates de verificação
npm run typecheck          # tsc --noEmit
npm test                   # node --import tsx --test 'src/**/*.test.ts'
```

Scripts a adicionar em `package.json`:

```json
{
  "m7": "tsx src/m7-tui/main.tsx",
  "m7-tui": "tsx src/m7-tui/main.tsx",
  "m7-replay": "tsx src/m7-tui/main.tsx --replay src/m7-tui/fixtures/turno-rico.jsonl",
  "test": "node --import tsx --test 'src/**/*.test.ts'"
}
```

Atalhos de teclado dentro da TUI:

| Tecla | Ação |
|---|---|
| `Enter` | envia o prompt (ou completa a sugestão, se a palette está aberta) |
| `/` no início | abre o autocomplete de comandos |
| `Tab` | completa o comando selecionado sem enviar |
| `↑` `↓` | navega na palette ou no modal de permissão |
| `Esc` | fecha a palette · recusa a permissão pendente · cancela o turno em voo *(nesta precedência)* |
| `Ctrl+C` | 1× cancela o turno · 2× em 2 s encerra |
| `Ctrl+D` | encerra imediatamente |
| `Ctrl+O` | alterna o painel de stderr do agente |

> `Ctrl+T` **não existe** — `<Static>` torna a expansão retroativa impossível (DD4). O comando `/thoughts` alterna a exibição dos próximos pensamentos.

---

## Project Structure

```
src/m7-tui/
├── main.tsx                  # entrypoint: parse de argv → createSource → render(<App/>) → cleanup
├── agents.ts                 # mapa AGENTS local + parse de flags (convenção autocontida do repo)
├── session.ts                # camada ACP, zero React: spawn, handshake, ring buffer de stderr, ponte de permissão
├── replay.ts                 # SessionSource a partir de .jsonl + gravador (--record) + parseRecordedLine
├── permissions.ts            # ★ puro: withPolicy(source, policy) — decorator de SessionSource
├── transcript.ts             # ★ view-model puro: ClientEvent → itens ordenados do transcript
├── commands.ts               # ★ view-model puro: availableCommands + locais → sugestões filtradas
├── ui/
│   ├── App.tsx               # composição, estado, troca de source com token de geração, atalhos globais
│   ├── TranscriptView.tsx    # <Static> para itens fechados (barreira de prefixo) + área viva
│   ├── Composer.tsx          # input próprio via useInput, guardado por isRawModeSupported
│   ├── CommandPalette.tsx    # popup de autocomplete
│   ├── PermissionModal.tsx   # modal de session/request_permission, com fila 1 de N
│   ├── StatusBar.tsx         # agente, capabilities anunciadas, modo, tokens, custo, estado do turno
│   └── useSpinner.ts         # hook de animação (~80ms/frame), só ativo com trabalho em voo
├── fixtures/
│   ├── turno-rico.jsonl      # thoughts + plan + 3 tool calls + permissão + usage
│   └── turno-minimo.jsonl    # só mensagens — prova a degradação
├── transcript.test.ts        # ★ testes do view-model
├── commands.test.ts          # ★ testes do autocomplete
└── permissions.test.ts       # ★ testes do decorator de política + parseRecordedLine + fixtures

techtalk/
└── modulo-7-tui-interface-de-terminal.md   # doc do módulo, esqueleto padrão do workshop
```

★ = puro, testável sem TTY, sem React, sem processo filho.

**Arquivos existentes que mudam:**

| Arquivo | Mudança |
|---|---|
| `package.json` | 4 scripts novos (incl. `test`, que hoje não existe), `ink` + `react`, `@types/react` em dev |
| `tsconfig.json` | `"jsx": "react-jsx"`, `include` com `**/*.tsx` |
| `README.md` | linha do `m7-tui`, atalhos do M7, nota de Node 22+ **e as correções de DD12** |
| `techtalk/index.md` | linha do Módulo 7 na tabela (90 min) + menção na nota de scaffolding |
| `techtalk/modulo-6-*.md` | rodapé de navegação: `Capstone →` vira `Módulo 7 →` |
| `techtalk/capstone-*.md` | rodapé `← Módulo 6` vira `← Módulo 7`; **uma linha** reconciliando "sem UI gráfica" com a existência do M7 |

---

## Code Style

Segue o que já existe no repo: TypeScript estrito, sem `any`, funções pequenas e nomeadas, `type` para dados, mensagens e comentários em pt-BR, emojis como vocabulário visual (precedente em `src/m3-reducer/render.ts`).

**Regra estrutural do módulo — a que importa:** o view-model é puro e a UI só lê dele.

```ts
// transcript.ts — puro. Nenhum import de React, Ink ou node:child_process.
export type TranscriptItem =
  | { kind: "user"; id: string; text: string }
  | { kind: "message"; id: string; messageId: string | null; text: string; open: boolean }
  | { kind: "thought"; id: string; messageId: string | null; text: string; open: boolean }
  | { kind: "tool"; id: string; title: string; tool: ToolKind | null; status: ToolCallStatus; locations: ToolCallLocation[] }
  | { kind: "plan"; id: string; entries: PlanEntry[] }
  | { kind: "system"; id: string; text: string };

export type TranscriptState = {
  items: TranscriptItem[];
  turn: TurnPhase;
  usage: TokenUsage | null;
  availableCommands: AvailableCommand[];
  currentModeId: string | null;
  observed: ObservedKinds;   // o que este agente de fato emitiu (DD10)
};

/** Mesma união discriminada do M3, projetada em linha do tempo em vez de acumulador. */
export function reduceTranscript(state: TranscriptState, event: ClientEvent): TranscriptState;

/** Barreira de prefixo (DD4): um item só fecha quando ele e todos os anteriores são terminais. */
export function splitClosedAndLive(items: TranscriptItem[]): [TranscriptItem[], TranscriptItem[]];
```

```tsx
// ui/TranscriptView.tsx — a UI não decide nada, só desenha o que o view-model diz.
export function TranscriptView({ items }: { items: TranscriptItem[] }) {
  const [closed, live] = splitClosedAndLive(items);
  return (
    <>
      {/* itens fechados vão para <Static>: desenhados uma vez, sem flicker no re-render */}
      <Static items={closed}>{(item) => <TranscriptRow key={item.id} item={item} />}</Static>
      {live.map((item) => <TranscriptRow key={item.id} item={item} />)}
    </>
  );
}

function ToolRow({ item }: { item: Extract<TranscriptItem, { kind: "tool" }> }) {
  const frame = useSpinner(item.status === "in_progress");
  const icon = item.status === "in_progress" ? frame : TOOL_STATUS_ICON[item.status];
  return (
    <Box borderStyle="round" borderColor={TOOL_STATUS_COLOR[item.status]} paddingX={1}>
      <Text>{icon} {TOOL_KIND_ICON[item.tool ?? "other"]} {item.title}</Text>
    </Box>
  );
}
```

**Convenções específicas do módulo:**

1. Diagnóstico vai para o painel de logs, não para `console.log`. *(O Ink 7 intercepta `console.log` com `patchConsole` e não corrompe o frame — F7 —, mas ele continua não sendo o canal de diagnóstico deste módulo.)*
2. Toda decisão de exibição é função de `TranscriptState`. Componente que consulta `process.argv` ou o processo filho é bug de camada.
3. Imports de tipo com `import type`, como no resto do repo.
4. Nada de `useEffect` com timer global: o spinner só existe enquanto há item em voo.
5. Eventos carregam token de geração; comparar antes de aplicar ao estado (DD8).

---

## Testing Strategy

**Runner:** `node:test` + `node:assert/strict`, executado via `node --import tsx --test 'src/**/*.test.ts'` — glob do repo inteiro, resolvido pelo Node 22, para que módulo futuro com teste entre no gate sem editar `package.json`. Zero dependência nova. Este é o **primeiro módulo do repo com testes automatizados** — hoje o gate é só `npm run typecheck`.

**Cobertura alvo: 100% dos ramos** em `transcript.ts`, `commands.ts`, `permissions.ts` e `parseRecordedLine`. Camada de UI (`ui/**`), `session.ts` e o I/O do replay não têm meta — são verificados por replay e teste manual.

| Alvo | Casos |
|---|---|
| `reduceTranscript` | chunks consecutivos concatenam no mesmo item, não criam itens novos |
| | mesmo kind com `messageId` **diferente** abre item novo (DD3) |
| | mesmo kind **sem** `messageId` concatena (fallback de degradação) |
| | `tool_call` seguido de `tool_call_update` atualiza o mesmo `toolCallId` |
| | `tool_call_update` sem `tool_call` prévio cria item (mesma tolerância do M3) |
| | `agent_message_chunk` depois de `agent_thought_chunk` fecha o pensamento e abre mensagem — **a ordem do transcript é preservada** |
| | `tool_call` no meio da mensagem fecha o item; chunk seguinte abre mensagem nova **depois** da tool |
| | `sessionUpdate` desconhecido retorna o estado intocado |
| | `usage_update` e `current_mode_update` alimentam a status bar |
| | `{kind:"note"}` vira item de sistema; `observed` registra o que o agente emitiu |
| `splitClosedAndLive` | tool call `in_progress` segura a barreira: itens posteriores não fecham (DD4) |
| | todos terminais → tudo fechado, `live` vazio |
| `filterCommands` | ranking prefixo > case-insensitive > substring; empate alfabético |
| | comandos locais e do agente coexistem e são distinguíveis |
| | colisão de nome: o local vence |
| | lista vazia (agente sem `available_commands_update`) devolve só os locais |
| | `input.hint` exposto na sugestão quando o comando aceita argumento |
| | `/` sozinho abre com a lista completa |
| `withPolicy` | `perguntar` repassa o evento intocado |
| | `permissiva` responde `allow_*` sem repassar e emite `note` |
| | `restritiva` permite `read`/`search`/`think`/`fetch` e recusa `execute`/`delete`/`move` |
| | agente que não oferece opção compatível → erro descrito, nunca opção inventada |
| `parseRecordedLine` | linha válida de cada `kind` desserializa; linha malformada é rejeitada com mensagem |
| | ambas as fixtures parseiam linha a linha e produzem transcript não-vazio |

**Verificação manual obrigatória antes de considerar pronto:**

1. `npm run m7-replay` — a UI inteira roda sem agente instalado
2. `npm run m7-replay | cat` — sem lixo ANSI, sem exceção de raw mode, exit 0
3. `npm run m7 -- claude` — turno real com tool calls e permissão
4. `npm run m7 -- opencode` — degradação visível, sem painel vazio, com a nota de ausência
5. `/agent opencode` no meio da sessão — troca a quente, transcript marcado, sem órfão
6. `Esc` no meio do turno → `stopReason: "cancelled"`, TUI continua usável
7. `/quit` → `pgrep -f acp` não retorna nada

---

## Boundaries

### Always
- Rodar `npm run typecheck && npm test` antes de qualquer commit
- Derivar toda a UI do view-model — componente nunca lê o processo filho nem `process.argv`
- Manter `transcript.ts`, `commands.ts` e `permissions.ts` livres de React, Ink e Node I/O
- Mandar o stderr do agente para o ring buffer, nunca para a tela principal — e despejá-lo no stderr real em saída por erro
- Degradar conforme DD10: anunciado na barra, observado governando painel, ausência nomeada
- Matar o processo filho e fechar a conexão em toda saída, inclusive erro fatal e trava dura
- Descartar evento cuja geração não é a corrente (DD8)
- Textos de UI e mensagens de erro em pt-BR
- Preservar o padrão `npm run mN -- <agente>` e o mapa `AGENTS` local ao módulo

### Ask first
- Adicionar **qualquer** dependência além de `ink`, `react` e `@types/react`
- Mudar `tsconfig.json` além de `jsx` e `include`
- Tocar em `src/m1-*` … `src/m6-*` (o M7 é aditivo; `README.md` está explicitamente autorizado por DD12)
- Alterar a rubrica ou as restrições de escopo do capstone além da linha de reconciliação prevista
- Elevar a exigência de Node no README acima de 22
- Estourar 1500 linhas de runtime no módulo ou 180 linhas em um arquivo

### Never
- Hardcodar a lista de slash commands de qualquer agente — ela vem de `available_commands_update`, ponto
- Inventar `PermissionOption` que o agente não ofereceu
- Matar o processo em `Ctrl+C` durante um turno sem antes tentar `session/cancel`
- Commitar fixture com segredo, token ou caminho pessoal — a sanitização é do gravador, mas a revisão é obrigatória
- Deixar teste falhando ou removê-lo sem aprovação
- Deixar processo de agente órfão após a saída
- Importar de outra pasta `src/mN-*`

---

## Success Criteria

Cada item é verificável por comando ou observação direta.

- [ ] `npm run typecheck` limpo
- [ ] `npm test` verde, com todos os casos da tabela de testes cobertos e 100% de ramos nos quatro alvos puros
- [ ] `npm run m7-replay` roda a TUI completa **sem nenhum agente instalado**
- [ ] `npm run m7-replay | cat` sai limpo, sem ANSI e sem exceção de raw mode
- [ ] `npm run m7 -- claude` e `npm run m7 -- opencode` renderizam corretamente; as diferenças aparecem como degradação nomeada, não como painel vazio ou crash
- [ ] Mensagem, pensamento, tool call, plano e itens de sistema são distinguíveis num screenshot estático, sem legenda
- [ ] Tool call em `in_progress` exibe spinner animado, segura a barreira do `<Static>` e troca para `✔`/`✖` ao concluir
- [ ] Digitar `/` abre a palette com os comandos vindos de `available_commands_update`; `Tab` completa; `↑`/`↓` navegam; agente sem comandos mostra só os locais com nota explicativa
- [ ] Permissão real abre modal com as `options` do agente; `Esc` responde `cancelled`; `--policy` resolve automaticamente e registra a decisão no transcript — **inclusive no replay**
- [ ] `/agent <nome>` troca a quente, marca o corte no transcript e não deixa processo órfão
- [ ] `/clear` abre sessão nova com o mesmo processo e conexão: tokens voltam a zero, `availableCommands` são repovoadas (DD13)
- [ ] `/mode` lista os modos anunciados e `/mode <id>` os altera; agente sem modos responde com a nota de degradação (DD14)
- [ ] `Esc` durante o turno produz `stopReason: "cancelled"` e a TUI segue utilizável para o próximo prompt
- [ ] `Ctrl+C` duplo encerra; `/quit` encerra sem deixar processo órfão (`pgrep -f acp` vazio)
- [ ] stderr do agente nunca aparece na tela principal; `Ctrl+O` mostra o painel; saída por erro despeja as últimas linhas
- [ ] `package.json` ganhou exatamente 3 dependências (`ink`, `react`, `@types/react`)
- [ ] `wc -l` do runtime ≤ 1500 e nenhum arquivo > 180 linhas
- [ ] `techtalk/modulo-7-tui-interface-de-terminal.md` existe e segue o esqueleto padrão: Outcome → Conceito → Demo → Prática guiada (40 min) → Desafio com critério de "pronto" → Checkpoint **descrito em prosa, no mesmo formato de M3–M6** (não questões escritas)
- [ ] `techtalk/index.md` lista o Módulo 7 com 90 min; navegação de M6 e capstone ajustada
- [ ] `README.md` documenta `m7-tui`, os atalhos e o requisito de Node 22+ — **e não contém mais referência a `block2/3/4`, a `src/run-client.ts` nem a "workshop de 4h"**
- [ ] A nota de reconciliação com a restrição *"sem UI gráfica"* do capstone está escrita

---

## Desenho instrucional do Módulo 7

O markdown descreve a prática em prosa e o repo carrega a solução de referência — mesma convenção dos módulos 3 a 6. A diferença do M7: é o primeiro módulo com `npm test`, então o "pronto" é objetivo em vez de narrado.

**Outcome:** *Ao final, você será capaz de derivar uma interface interativa completa do stream de `session/update`, mantendo o view-model puro e a camada de UI ignorante do protocolo.*

**Demo:** `npm run m7-replay` primeiro (determinístico, sem auth), depois o mesmo prompt em `claude` e em `opencode` lado a lado.

**Prática guiada (40 min) — roda 100% offline:** escrever `reduceTranscript`, projetando o mesmo update do M3 numa linha do tempo em vez de num acumulador. A UI, a fonte de eventos e as fixtures já vêm dadas; ninguém fica travado por autenticação aos cinco minutos. O feedback é imediato: `npm test` verde e `npm run m7-replay` mostrando a UI viva.

**Desafio:** implementar `commands.ts` do zero — o autocomplete de slash commands, **proibido hardcodar a lista**, o que força passar por `available_commands_update`. *Pronto = `commands.test.ts` verde + a palette abre no `claude` com os comandos dele + um agente sem comandos mostra só os locais, com a nota.* Cumpre a regra do workshop de exercitar contra dois agentes.

**Checkpoint:** quiz — por que o view-model é puro; qual update carrega qual informação de interface; o que `messageId` resolve; por que `request_permission` é request e não notification. *Descrito em prosa, no formato de M3–M6: nenhum módulo do repo tem questões escritas, e o M7 não vai ser o primeiro.*

**Duração no índice:** 90 min (mesma faixa de M3/M4/M6), levando o total do workshop de ~8 h para ~9,5 h + capstone — número que o README passa a refletir (DD12).

---

## Decisões menores assumidas

Sem impacto estrutural; corrigíveis a qualquer momento antes da implementação.

1. `cwd` da sessão = `process.cwd()`, como em M3/M4.
2. `--record` ativo durante um `/agent` ou `/clear` continua gravando no mesmo arquivo, com evento de nota marcando o corte.
3. Fila de permissões é FIFO; o modal mostra `1 de N` quando há mais de uma pendente.
4. `--speed <n>` divide os `dt` do replay; padrão `1`.
5. Permissão pendente quando o usuário dá `/clear` ou `/agent`: responde `cancelled` antes de descartar a source — nunca deixa o agente bloqueado esperando resposta que não virá.

---

## Open Questions

Nenhuma em aberto. As quatro originais foram resolvidas no refino:

1. ~~Tela alternativa ligada por padrão?~~ → **não**; inline preserva o scrollback para a plateia. Flag `--alt-screen` liga, e é opção nativa do Ink (F8).
2. ~~Qual agente grava a fixture "rica"?~~ → **nenhum**; fixtures escritas à mão e com nome neutro (DD11), com `--record` disponível para regravar.
3. ~~Duração do Módulo 7 no índice.~~ → **90 min**, com a contradição do README ("workshop de 4h") corrigida junto (DD12).
4. ~~O quiz entra nesta change?~~ → **sim, descrito em prosa**, no formato dos outros seis módulos — nenhum deles tem questões escritas, e o M7 não vai ser o primeiro.
