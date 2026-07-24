# ACP na Prática: Orquestrando Coding Agents na Sua Aplicação

> Techtalk sobre o **Agent Client Protocol (ACP)** para programadores seniores, com exemplos em **TypeScript**.
> Enquadramento agnóstico: o "cliente" ACP não é um editor — é **qualquer aplicação que você construir**.

---

## Tese da techtalk

A documentação oficial apresenta o ACP pela ótica original: editores de código abstraindo detalhes de agentes. Esta techtalk inverte a perspectiva: **o ACP é uma interface universal para embutir e orquestrar coding agents intercambiáveis em qualquer software** — um serviço de CI, um pipeline de build, um backend de produto, uma CLI interna. O editor é apenas o primeiro caso de uso, não o único.

O que o protocolo padroniza não muda; o que muda é quem você entende que está do lado do cliente: **você**.

---

## Transformação (outcome da techtalk)

> **Ao final, você será capaz de construir uma aplicação TypeScript que atua como cliente ACP: conecta múltiplos coding agents intercambiáveis, roteia tarefas para combinações distintas de agente + modelo + configuração, consome o streaming de progresso em tempo real e media permissões e acesso a arquivos/terminal segundo políticas da própria aplicação.**

| Pergunta | Resposta |
|---|---|
| **Estado "antes"** | Programa bem em TypeScript/Node, domina APIs e processos, já usou coding agents como *usuário* (CLI/editor), nunca falou ACP |
| **Gap** | Semântica do protocolo, JSON-RPC bidirecional sobre stdio, ciclo de vida de sessões e turnos, mediação de permissões, padrões de orquestração multi-agente |
| **Prova da transformação** | Capstone: um orquestrador de pipeline funcionando, com agentes trocáveis por configuração |

---

## Público-alvo e pré-requisitos

**Para quem é:** programadores seniores que querem usar coding agents como *componentes de software* dentro de suas próprias aplicações.

**Pré-requisitos explícitos:**

- TypeScript e Node.js com fluência (async/await, streams, `child_process`)
- Familiaridade com JSON-RPC ou protocolos request/response similares (LSP conta)
- Noção prática do que um coding agent faz (ter usado Claude Code, Gemini CLI, Goose ou similar como usuário)
- **Não** é necessário conhecimento prévio de ACP nem de MCP

**O que esta techtalk NÃO é:**

- Não é sobre um editor específico (Zed, Neovim etc.)
- Não é sobre um agente ou fornecedor específico — agentes são tratados como implementações intercambiáveis do protocolo
- Não é sobre prompt engineering nem construção de agentes (o lado *agent* do protocolo é coberto só o suficiente para depurar o lado *client*)

---

## Estratégia de avaliação (desenhada antes do conteúdo)

Proof stack:

1. **Consegue explicar?** — Quiz curto ao fim de cada módulo (4–6 questões, aplicação e não memorização)
2. **Consegue fazer com apoio?** — Exercício guiado em todo módulo (nenhum módulo é só leitura)
3. **Consegue fazer sozinho?** — Desafio independente por módulo, com critério de "pronto" explícito
4. **Consegue no mundo real?** — Capstone com brief, rubrica e restrições de escopo

Proporção alvo: **~40% conteúdo, ~60% prática**.

---

## Visão geral da estrutura

| # | Módulo | Outcome resumido | Duração estimada |
|---|---|---|---|
| 0 | [Boas-vindas e setup](modulo-0-boas-vindas-e-setup.md) | Ambiente pronto e mapa geral | 15 min |
| 1 | [O problema M×N e a anatomia do ACP](modulo-1-problema-mxn-e-anatomia-do-acp.md) | Justificar quando/por que usar ACP e descrever sua arquitetura | 60 min |
| 2 | [Handshake e ciclo de vida da conexão](modulo-2-handshake-e-ciclo-de-vida-da-conexao.md) | Conectar um agente via SDK: initialize, capabilities, sessões | 75 min |
| 3 | [O turno de prompt: streaming de `session/update`](modulo-3-turno-de-prompt-streaming-session-update.md) | Consumir e reduzir o stream de eventos de um turno | 90 min |
| 4 | [Bidirecionalidade: permissões, arquivos e terminal](modulo-4-bidirecionalidade-permissoes-arquivos-e-terminal.md) | Implementar os handlers client-side e um motor de políticas | 90 min |
| 5 | [Contexto e ferramentas: MCP servers e content blocks](modulo-5-contexto-e-ferramentas-mcp-servers-e-content-blocks.md) | Injetar contexto e ferramentas próprias no agente | 60 min |
| 6 | [Orquestração multi-agente](modulo-6-orquestracao-multi-agente.md) | Abstrair agentes atrás de uma interface e roteá-los por tarefa | 90 min |
| — | **[Capstone: orquestrador de pipeline](capstone-orquestrador-de-pipeline.md)** | Provar a transformação completa | 4–6 h |
| — | [Próximos passos](proximos-passos.md) | Evitar o "e agora?" | 15 min |

Cada módulo segue o mesmo esqueleto: **Outcome → Conceito → Demo → Prática guiada → Desafio → Checkpoint (quiz)**.

---

## Apêndice — Fontes e notas de design

**Fontes primárias:** agentclientprotocol.com (introduction, architecture), documentação e schema oficiais do protocolo via Context7 (`/agentclientprotocol/agent-client-protocol`), SDK TypeScript `@agentclientprotocol/sdk`.

**Notas de design:**

- Backward design: capstone e checkpoints definidos antes do conteúdo; todo conteúdo listado habilita uma avaliação
- Neutralidade como requisito verificável: todo exercício a partir do Módulo 1 exige rodar contra **dois** agentes distintos
- Progressão de scaffolding: protocolo cru (M1) → SDK (M2) → consumo (M3) → autoridade (M4) → composição (M5) → orquestração (M6) → prova (capstone)
- Ancoragem na versão estável do protocolo; material sobre drafts é marcado como tal e isolado em "Próximos passos"
