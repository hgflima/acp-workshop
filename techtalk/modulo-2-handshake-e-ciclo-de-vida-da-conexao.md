# Módulo 2 — Handshake e ciclo de vida da conexão

**Outcome:** *Ao final, você será capaz de estabelecer uma conexão ACP via SDK TypeScript, negociar versão e capabilities, autenticar quando exigido e gerenciar múltiplas sessões concorrentes.*

**Conceito:**

- `initialize`: negociação de `protocolVersion`, troca de `capabilities` (o que o cliente oferece: `fs`, `terminal`; o que o agente suporta: tipos de prompt, MCP), `authMethods`
- `authenticate`: quando e como agentes exigem autenticação
- `session/new` e `session/load`: sessões como unidades de trabalho isoladas; **uma conexão, N sessões concorrentes** — a primitiva que viabiliza orquestração
- O SDK TypeScript: registrando handlers tipados e conectando ao subprocesso

**Demo:** cliente mínimo com o SDK conectando, criando duas sessões concorrentes no mesmo agente.

**Prática guiada (30 min):** construir o `connectAgent(command, args)` que retorna uma conexão inicializada — a base reutilizada em todos os módulos seguintes.

**Desafio:** degradação graciosa — o cliente detecta pela negociação de capabilities que um recurso não está disponível e se adapta sem quebrar. *Pronto = mesmo código roda contra os dois agentes instalados, logando o que cada um suporta.*

**Checkpoint:** quiz — ordem correta do lifecycle, o que acontece com versões incompatíveis, para que serve cada capability.

---

[← Módulo 1](modulo-1-problema-mxn-e-anatomia-do-acp.md) · [Índice](index.md) · [Módulo 3 →](modulo-3-turno-de-prompt-streaming-session-update.md)
