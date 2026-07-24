# Módulo 4 — Bidirecionalidade: permissões, arquivos e terminal

**Outcome:** *Ao final, você será capaz de implementar os handlers que o agente invoca na sua aplicação — `session/request_permission`, `fs/read_text_file`, `fs/write_text_file` e terminal — transformando-os em um motor de políticas programável.*

**Conceito:**

- A inversão: aqui o **agente chama você**. Sua aplicação é a autoridade sobre o mundo do agente
- `session/request_permission`: subject, options (`allow_once`, `reject_once`, variantes "always"), outcomes (`selected`, `cancelled`)
- Por que isso importa fora do editor: sem um humano na frente da tela, **a política é código** — auto-aprovar leituras, negar escrita fora do diretório do projeto, escalar operações destrutivas para um humano assíncrono
- `fs/*`: o agente enxerga os arquivos *através de você* — abre a porta para workspaces virtuais, buffers não salvos, sandboxing e auditoria
- Terminal como capability opcional e seus riscos

**Demo:** dois handlers de permissão para o mesmo agente — um "aprova tudo" e um restritivo — mostrando o comportamento do agente mudar sem mudar o prompt.

**Prática guiada (40 min):** implementar um `PermissionPolicy` declarativo (regras por `ToolKind` + path matching) plugado no handler de `request_permission`.

**Desafio:** workspace auditado — todos os `fs/write_text_file` passam por um diretório staging com diff logado; nada toca o disco real sem aprovação da política. *Pronto = rodar uma tarefa de refactoring e apresentar o audit log completo das operações interceptadas.*

**Checkpoint:** quiz — cenários de política ("o agente pede X; sua política responde o quê?"), consequências de anunciar ou não cada capability no `initialize`.

---

[← Módulo 3](modulo-3-turno-de-prompt-streaming-session-update.md) · [Índice](index.md) · [Módulo 5 →](modulo-5-contexto-e-ferramentas-mcp-servers-e-content-blocks.md)
