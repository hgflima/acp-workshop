# Módulo 3 — O turno de prompt: streaming de `session/update`

**Outcome:** *Ao final, você será capaz de enviar prompts, consumir o stream de notificações `session/update` reduzindo-o a um estado coerente, e tratar corretamente todos os `stopReason` — incluindo cancelamento.*

**Conceito:**

- Anatomia de um turno: `session/prompt` (content blocks: texto, recursos) → stream de `session/update` → `PromptResponse` com `stopReason`
- As variantes de update e o que cada uma significa para a aplicação: `agent_message_chunk`, `agent_thought_chunk`, `tool_call` / `tool_call_update` (status, kind, locations), `plan`, `current_mode_update`, `available_commands_update`, `usage_update`
- `stopReason` como contrato de controle: `end_turn`, `max_tokens`, `max_turn_requests`, `refusal`, `cancelled` — cada um exige uma reação diferente do orquestrador
- `session/cancel` e por que cancelamento é assíncrono

**Demo:** prompt real com o stream bruto logado lado a lado com uma visão renderizada.

**Prática guiada (40 min):** escrever um **reducer de sessão**: `(estado, update) → estado`, acumulando mensagem do agente, linha do tempo de tool calls e plano corrente. Padrão central da techtalk — é ele que qualquer UI ou log estruturado consome depois.

**Desafio:** timeline completa de um turno impressa ao final (ferramentas executadas, arquivos tocados via `locations`, tokens via `usage_update`) + cancelamento por timeout tratando `stopReason: cancelled` sem crash. *Pronto = a timeline é idêntica rodando duas vezes o mesmo prompt determinístico de teste.*

**Checkpoint:** quiz — mapear cada `stopReason` à reação correta de um orquestrador; identificar qual update carrega qual informação.

---

[← Módulo 2](modulo-2-handshake-e-ciclo-de-vida-da-conexao.md) · [Índice](index.md) · [Módulo 4 →](modulo-4-bidirecionalidade-permissoes-arquivos-e-terminal.md)
