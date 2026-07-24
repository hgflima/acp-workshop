# Módulo 5 — Contexto e ferramentas: MCP servers e content blocks

**Outcome:** *Ao final, você será capaz de injetar contexto (recursos embutidos no prompt) e ferramentas próprias (MCP servers configurados via `session/new`) em qualquer agente conectado.*

**Conceito:**

- Content blocks no prompt além de texto: recursos embutidos (`resource`), imagens — condicionados às prompt capabilities negociadas
- Configuração de MCP servers na criação da sessão: transportes stdio e HTTP; o cliente decide quais ferramentas o agente ganha
- O triângulo completo: **sua aplicação (client ACP) → agente → suas ferramentas (MCP)** — o agente é intercambiável no meio
- Anti-pattern coberto: despejar contexto gigante no prompt vs. expor uma ferramenta de consulta

**Demo:** o mesmo MCP server caseiro (ex.: consulta ao banco de tarefas da aplicação) entregue a dois agentes diferentes, ambos usando-o sem qualquer código específico de agente.

**Prática guiada (25 min):** passar um MCP server stdio na `session/new` e verificar, pelos `tool_call` updates do Módulo 3, o agente usando a ferramenta.

**Desafio:** prompt que combina instrução + recurso embutido + ferramenta MCP, respeitando as capabilities negociadas (com fallback quando o agente não suporta `embeddedContext`). *Pronto = funciona nos dois agentes instalados, com o fallback demonstrado.*

**Checkpoint:** quiz — MCP vs ACP (quem fala com quem), o que pertence ao prompt vs. a uma ferramenta.

---

[← Módulo 4](modulo-4-bidirecionalidade-permissoes-arquivos-e-terminal.md) · [Índice](index.md) · [Módulo 6 →](modulo-6-orquestracao-multi-agente.md)
