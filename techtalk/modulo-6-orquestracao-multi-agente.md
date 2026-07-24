# Módulo 6 — Orquestração multi-agente

**Outcome:** *Ao final, você será capaz de projetar uma camada de orquestração que trata agentes como recursos intercambiáveis: registro por configuração, roteamento tarefa → (agente, modelo, configuração), execução concorrente e recuperação orientada por `stopReason`.*

**Conceito:**

- A interface `AgentAdapter`: comando, args, env, capabilities esperadas — agentes viram **entradas de configuração**, não código
- Passagem de modelo/nível de esforço: o que o protocolo padroniza (session modes, config options) vs. o que cada agente expõe via flags próprias — e como isolar essa variação no adapter
- Topologias de execução: sessão por tarefa; concorrência via múltiplas sessões e múltiplos processos; quando isolar por processo
- Ciclo de vida de tarefa dirigido por `stopReason`: retry em `max_turn_requests`, escalonamento (agente/modelo mais capaz) em `refusal` ou falha de qualidade, orçamento via `usage_update`
- Roteamento: por tipo de tarefa, custo, capacidade — a mecânica que viabiliza qualquer arranjo (um kanban de etapas de desenvolvimento é *um* exemplo; um pipeline de CI ou uma fila de issues são outros)

**Demo:** a mesma tarefa despachada para dois agentes com configurações distintas, resultados e custos comparados a partir do reducer do Módulo 3.

**Prática guiada (40 min):** construir o `AgentRegistry` carregado de um arquivo de configuração; o código de orquestração referencia agentes apenas por nome lógico.

**Desafio:** executor concorrente — N tarefas, M agentes, política de retry com escalonamento baseada em `stopReason`. *Pronto = trocar o agente de uma classe de tarefas editando só a configuração, sem tocar em código.*

**Checkpoint:** quiz — desenhar o roteamento para três cenários dados (restrição de custo, restrição de qualidade, restrição de latência).

---

[← Módulo 5](modulo-5-contexto-e-ferramentas-mcp-servers-e-content-blocks.md) · [Índice](index.md) · [Capstone →](capstone-orquestrador-de-pipeline.md)
