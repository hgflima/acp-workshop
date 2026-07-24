# Capstone — Orquestrador de pipeline de desenvolvimento

**Brief:** construir uma aplicação TypeScript de linha de comando (ou serviço) que recebe a definição de um pipeline — uma sequência de estágios, cada estágio descrevendo uma tarefa e uma combinação `agente + modelo + configuração` — e o executa de ponta a ponta contra um repositório de trabalho.

**Requisitos (rubrica):**

| Critério | Prova |
|---|---|
| Agentes intercambiáveis | Pelo menos 2 agentes reais funcionando; troca por configuração, zero mudança de código |
| Ciclo de vida correto | initialize/capabilities/sessões conforme o protocolo; degradação graciosa de capabilities |
| Streaming consumido | Log estruturado por estágio derivado do reducer de `session/update` (mensagens, tool calls, plano, uso) |
| Mediação ativa | Motor de políticas de permissão + escrita de arquivos auditada (staging ou equivalente) |
| Controle de execução | Tratamento explícito de todos os `stopReason`, com pelo menos uma política de retry/escalonamento |
| Concorrência | Estágios independentes executam em paralelo |

**Restrições de escopo (anti-scope-creep):** sem UI gráfica (CLI basta), sem persistência além de arquivos, sem suporte a transporte remoto, 2 agentes são suficientes. Exemplo de "pronto": um pipeline de 3 estágios (ex.: *planejar → implementar → revisar*) rodando contra um repositório de exemplo, com o audit log e o relatório de custo impressos ao final.

**Entrega:** repositório + README com instruções de execução + gravação ou transcript de uma execução completa.

---

[← Módulo 6](modulo-6-orquestracao-multi-agente.md) · [Índice](index.md) · [Próximos passos →](proximos-passos.md)
