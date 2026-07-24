# Módulo 1 — O problema M×N e a anatomia do ACP

**Outcome:** *Ao final, você será capaz de explicar a arquitetura do ACP (processos, transporte, papéis) e decidir com justificativa quando usar ACP versus a API/SDK direto de um agente.*

**Conceito:**

- O problema M×N: cada par aplicação×agente exigindo integração customizada; a analogia com o LSP
- Papéis do protocolo: **Client** (sua aplicação) e **Agent** (subprocesso que ela dispara)
- Transporte: JSON-RPC sobre stdin/stdout; stderr para logs; transportes remotos (HTTP/WebSocket) como direção futura do protocolo
- Reuso de tipos do MCP — e a distinção crucial **MCP ≠ ACP** (MCP: agente consome ferramentas; ACP: aplicação consome agentes)
- Trade-offs honestos: quando ACP vale a pena (multiplicidade/troca de agentes) e quando não (acoplamento aceitável a um único fornecedor)

**Demo:** disparar um agente como subprocesso e conversar com ele em JSON-RPC **cru**, sem SDK — escrever um `initialize` à mão no stdin e ler a resposta.

**Prática guiada (25 min):** script Node que spawna um agente, envia `initialize` cru e loga a resposta formatada. Ver o protocolo "de verdade" antes de qualquer abstração.

**Desafio:** repetir com um **segundo agente** diferente e diffar as respostas de `initialize` (capabilities e authMethods divergentes). *Pronto = uma tabela comparativa das capabilities dos dois agentes.*

**Checkpoint:** quiz — cenários de decisão ("integraria via ACP ou via SDK direto? por quê?"), identificação de papéis em um diagrama de sequência.

---

[← Módulo 0](modulo-0-boas-vindas-e-setup.md) · [Índice](index.md) · [Módulo 2 →](modulo-2-handshake-e-ciclo-de-vida-da-conexao.md)
