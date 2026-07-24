# Todo — C-0001 · Módulo 7: TUI multi-agente como cliente ACP

> Detalhes, critérios de aceitação e verificação de cada item: `plan.md` (mesma pasta).
> Gate de toda tarefa: `npm run typecheck && npm test` verdes antes de commitar.

## Fase 1 — Núcleo puro (offline, sem UI)

- [x] T1 — Fundação: deps, tsconfig e o contrato SessionSource
      Deps: nenhuma
      Escopo: S
      `package.json` (ink, react, @types/react + scripts m7/m7-tui/m7-replay/test), `tsconfig.json` (`jsx`, `include`), `src/m7-tui/types.ts`
- [x] T2 — transcript.ts ★ + testes
      Deps: T1
      Escopo: M
      `reduceTranscript` (DD3), `splitClosedAndLive` (DD4), `observed` + nota única de degradação (DD10), teste de **monotonicidade do prefixo**, 100% de ramos
- [x] T3 — replay.ts + fixtures escritas à mão
      Deps: T1, T2
      Escopo: M
      `parseRecordedLine` (DD6), `ReplaySource`, `turno-rico.jsonl`, `turno-minimo.jsonl`, cap de 400 ms, `--speed`

### ✅ Checkpoint 1 — Núcleo puro
- [ ] `npm run typecheck` limpo · `npm test` verde
- [ ] 100% de ramos em `transcript.ts` e `parseRecordedLine`
- [ ] `wc -l` runtime ≈ 350 · revisão humana da fronteira de item (DD3)

## Fase 2 — Primeira fatia vertical: fixture na tela

- [x] T4 — UI mínima em autoplay
      Deps: T2, T3
      Escopo: L
      `main.tsx`, `ui/App.tsx`, `ui/TranscriptView.tsx` (`<Static>` + área viva), `ui/StatusBar.tsx`, `ui/useSpinner.ts`
- [x] T5 — Composer.tsx + teclado + guarda isRawModeSupported
      Deps: T4
      Escopo: S
      Enter envia · composer bloqueia no turno · `Esc` cancela · sem TTY vira autoplay (DD7)

### ✅ Checkpoint 2 — Demo offline navegável
- [ ] `npm run m7-replay` dirigível por teclado
- [ ] `npm run m7-replay | cat` sem ANSI e exit 0 (RNF3)
- [ ] `SIGWINCH` não corrompe o frame vivo (RNF6)

## Fase 3 — Interatividade completa, ainda sem agente

- [x] T6 — commands.ts ★ + testes + CommandPalette.tsx
      Deps: T5
      Escopo: M
      lista vinda de `available_commands_update` (**nunca hardcodada**), locais com badge, colisão → local vence, ranking, `Tab`/`↑`/`↓`/`Esc`
- [ ] T7 — permissions.ts ★ + testes + PermissionModal.tsx + --policy
      Deps: T5, T6
      Escopo: M
      `withPolicy` (DD5), fila FIFO com `1 de N`, `Esc` → `cancelled`, decisão automática vira item de sistema

### ✅ Checkpoint 3 — Demo completa sem agente nenhum
- [ ] `npm run m7-replay` exercita transcript, palette, modal e status bar
- [ ] 100% de ramos nos **quatro** alvos puros
- [ ] `wc -l` runtime ≈ 950 · revisão humana antes do agente real

## Fase 4 — Agente real

- [ ] T8 — agents.ts + connect.ts
      Deps: T7
      Escopo: M
      mapa `AGENTS` local, spawn com `stdio: pipe/pipe/pipe`, `initialize` + `authenticate`, ring buffer de 200 linhas de stderr
- [ ] T9 — session.ts: loop contínuo + ponte de permissão
      Deps: T8
      Escopo: M
      `connect(stream)` (não `connectWith`), loop desde o `start()`, `prompt`/`cancel`, permissão real resolvida pela UI

### ✅ Checkpoint 4 — Agente real de ponta a ponta
- [ ] `npm run m7 -- claude` (turno com tool call + permissão)
- [ ] `npm run m7 -- opencode` (degradação **nomeada**, sem painel vazio)
- [ ] `Esc` → `stopReason: "cancelled"` e a TUI segue usável · `pgrep -f acp` vazio

## Fase 5 — Ciclo de vida, gravação e material

- [ ] T10 — Saída e diagnóstico (DD9/RF7/RF8)
      Deps: T9
      Escopo: M
      Ctrl+C duplo, Ctrl+D, trava dura de 2 s, `/quit`, painel `Ctrl+O`//logs`, dump do stderr em saída por erro
- [ ] T11 — /clear, /mode, /agent + useSourceLifecycle.ts
      Deps: T10
      Escopo: M
      token de geração (DD8), sessão nova sem derrubar processo (DD13), `session/set_mode` (DD14), `/thoughts`, `/help`
- [ ] T12 — Gravação --record sanitizada
      Deps: T11
      Escopo: S
      envelope de DD6, `$HOME`/cwd → `~/workspace` na escrita, sobrevive a `/agent` e `/clear`
- [ ] T13 — Docs: M7, índice, navegação e correções do README (DD12)
      Deps: T12
      Escopo: M
      `techtalk/modulo-7-*.md`, índice com 90 min, rodapés de M6/capstone, README sem `block2/3/4`, sem `run-client.ts`, sem "4h", com Node 22+

### ✅ Checkpoint final — Success Criteria do spec
- [ ] `npm run typecheck` · `npm test` (100% de ramos nos quatro alvos puros)
- [ ] `npm run m7-replay` e `npm run m7-replay | cat` (exit 0)
- [ ] `npm run m7 -- claude` e `-- opencode`; `/agent`, `/clear`, `/mode`, `Esc`, `Ctrl+C`, `/quit`
- [ ] `wc -l` runtime ≤ 1500 · nenhum arquivo > 180 linhas
- [ ] `package.json` com exatamente 3 dependências novas
- [ ] `pgrep -f acp` vazio · fixtures revisadas contra segredo/caminho pessoal
- [ ] Checklist de "Success Criteria" do `spec.md` percorrido item a item
