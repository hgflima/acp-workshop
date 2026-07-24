import * as acp from "@agentclientprotocol/sdk";

export type PolicyEffect = "allow" | "deny";

export type PolicyRule = {
  description: string;
  kinds: acp.ToolKind[];
  pathPrefix?: string;
  effect: PolicyEffect;
};

export type PermissionPolicy = {
  name: string;
  defaultEffect: PolicyEffect;
  rules: PolicyRule[];
};

export type PolicyDecision = {
  effect: PolicyEffect;
  reason: string;
};

export function permissivePolicy(): PermissionPolicy {
  return {
    name: "permissiva",
    defaultEffect: "allow",
    rules: [],
  };
}

export function restrictivePolicy(workspaceRoot: string): PermissionPolicy {
  return {
    name: "restritiva",
    defaultEffect: "deny",
    rules: [
      {
        description: "leituras, buscas e raciocínio são sempre seguros",
        kinds: ["read", "search", "think", "fetch"],
        effect: "allow",
      },
      {
        description: "edição permitida somente dentro do workspace",
        kinds: ["edit"],
        pathPrefix: workspaceRoot,
        effect: "allow",
      },
      {
        description: "execução de comandos e operações destrutivas são bloqueadas",
        kinds: ["execute", "delete", "move"],
        effect: "deny",
      },
    ],
  };
}

export function decide(policy: PermissionPolicy, toolCall: acp.ToolCallUpdate): PolicyDecision {
  const kind = toolCall.kind ?? "other";
  const paths = pathsOf(toolCall);
  for (const rule of policy.rules) {
    if (ruleMatches(rule, kind, paths)) {
      return { effect: rule.effect, reason: rule.description };
    }
  }
  return {
    effect: policy.defaultEffect,
    reason: `nenhuma regra casou — vale o padrão da política "${policy.name}"`,
  };
}

export function chooseOption(
  effect: PolicyEffect,
  options: acp.PermissionOption[],
): acp.PermissionOption {
  const acceptable: acp.PermissionOptionKind[] =
    effect === "allow" ? ["allow_once", "allow_always"] : ["reject_once", "reject_always"];
  const option = options.find((candidate) => acceptable.includes(candidate.kind));
  if (option === undefined) {
    const offered = options.map((candidate) => candidate.kind).join(", ");
    throw new Error(`nenhuma opção compatível com "${effect}" — o agente ofereceu: ${offered}`);
  }
  return option;
}

function pathsOf(toolCall: acp.ToolCallUpdate): string[] {
  const fromLocations = (toolCall.locations ?? []).map((location) => location.path);
  const fromDiffs = (toolCall.content ?? []).flatMap((item) =>
    item.type === "diff" ? [item.path] : [],
  );
  return [...fromLocations, ...fromDiffs];
}

function ruleMatches(rule: PolicyRule, kind: acp.ToolKind, paths: string[]): boolean {
  if (!rule.kinds.includes(kind)) {
    return false;
  }
  const prefix = rule.pathPrefix;
  if (prefix === undefined) {
    return true;
  }
  return paths.some((path) => path.startsWith(prefix));
}
