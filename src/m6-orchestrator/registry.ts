import { readFileSync } from "node:fs";

export interface ExpectedCapabilities {
  loadSession?: boolean;
  image?: boolean;
  audio?: boolean;
  embeddedContext?: boolean;
}

export interface AgentEntry {
  command: string;
  args: string[];
  env: Record<string, string>;
  install: string;
  expectedCapabilities: ExpectedCapabilities;
}

export interface TaskRoute {
  agent: string;
  escalateTo: string;
}

export interface BudgetPolicy {
  maxCostPerTask: number;
  maxContextRatioPerTask: number;
}

export interface OrchestrationPolicy {
  concurrency: number;
  maxAttemptsPerAgent: number;
  budget: BudgetPolicy;
}

export interface AgentRegistry {
  agents: Record<string, AgentEntry>;
  routes: Record<string, TaskRoute>;
  policy: OrchestrationPolicy;
}

export function loadRegistry(path: string): AgentRegistry {
  const registry = JSON.parse(readFileSync(path, "utf8")) as AgentRegistry;
  for (const [kind, route] of Object.entries(registry.routes)) {
    requireKnownAgent(registry, route.agent, `a rota "${kind}"`);
    requireKnownAgent(registry, route.escalateTo, `o escalonamento da rota "${kind}"`);
  }
  return registry;
}

function requireKnownAgent(registry: AgentRegistry, name: string, where: string): void {
  if (!registry.agents[name]) {
    const known = Object.keys(registry.agents).join(", ");
    throw new Error(`agents.json inválido: ${where} aponta para "${name}", que não existe no registro (${known})`);
  }
}

export function routeForTaskKind(registry: AgentRegistry, kind: string): TaskRoute {
  const route = registry.routes[kind];
  if (!route) {
    throw new Error(`nenhuma rota no agents.json para tarefas do tipo "${kind}"`);
  }
  return route;
}

export function overrideAllRoutes(
  registry: AgentRegistry,
  worker: string | undefined,
  escalation: string | undefined,
): void {
  if (!worker) {
    return;
  }
  for (const kind of Object.keys(registry.routes)) {
    registry.routes[kind] = { agent: worker, escalateTo: escalation ?? worker };
  }
}
