import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import * as acp from "@agentclientprotocol/sdk";

type AuditEntry = {
  timestamp: string;
  operation: string;
  target: string;
  detail: string;
};

export class AuditedWorkspace {
  private readonly auditEntries: AuditEntry[] = [];

  constructor(
    private readonly workspaceRoot: string,
    private readonly stagingDir: string,
  ) {
    rmSync(stagingDir, { recursive: true, force: true });
    mkdirSync(stagingDir, { recursive: true });
  }

  seedVirtualFile(relativePath: string, content: string): string {
    const realPath = join(this.workspaceRoot, relativePath);
    const stagedPath = this.stagedPathFor(realPath);
    mkdirSync(dirname(stagedPath), { recursive: true });
    writeFileSync(stagedPath, content, "utf8");
    this.record("seed", realPath, `arquivo virtual criado direto no staging: ${stagedPath}`);
    return realPath;
  }

  readTextFile(params: acp.ReadTextFileRequest): acp.ReadTextFileResponse {
    const stagedPath = this.stagedPathFor(params.path);
    const servedFromStaging = existsSync(stagedPath);
    const sourcePath = servedFromStaging ? stagedPath : params.path;
    if (!existsSync(sourcePath)) {
      this.record("read", params.path, "arquivo inexistente — erro devolvido ao agente");
      throw new Error(`arquivo não encontrado: ${params.path}`);
    }
    const fullContent = readFileSync(sourcePath, "utf8");
    const content = sliceLines(fullContent, params.line ?? null, params.limit ?? null);
    this.record(
      "read",
      params.path,
      servedFromStaging ? "servido do staging (workspace virtual)" : "servido do disco real",
    );
    return { content };
  }

  writeTextFile(params: acp.WriteTextFileRequest): acp.WriteTextFileResponse {
    const stagedPath = this.stagedPathFor(params.path);
    const previousContent = this.currentContentOf(params.path, stagedPath);
    mkdirSync(dirname(stagedPath), { recursive: true });
    writeFileSync(stagedPath, params.content, "utf8");
    const diffLines = computeLineDiff(previousContent, params.content);
    logDiff(params.path, diffLines);
    this.record(
      "write",
      params.path,
      `desviada para o staging (${diffLines.length} linha(s) no diff): ${stagedPath}`,
    );
    return {};
  }

  record(operation: string, target: string, detail: string): void {
    this.auditEntries.push({
      timestamp: new Date().toISOString(),
      operation,
      target,
      detail,
    });
  }

  printAuditLog(): void {
    console.log("\n" + "=".repeat(72));
    console.log(`📋 audit log — ${this.auditEntries.length} operação(ões) interceptada(s) pelo client`);
    console.log("=".repeat(72));
    for (const entry of this.auditEntries) {
      console.log(`[${entry.timestamp}] ${entry.operation.padEnd(10)} ${entry.target}`);
      console.log(`  → ${entry.detail}`);
    }
    console.log(`\n💡 nada tocou o disco real: toda escrita está em ${this.stagingDir}`);
  }

  private stagedPathFor(realPath: string): string {
    const relativePath = relative(this.workspaceRoot, realPath);
    const isInsideWorkspace = !relativePath.startsWith("..") && !isAbsolute(relativePath);
    if (isInsideWorkspace) {
      return join(this.stagingDir, relativePath);
    }
    return join(this.stagingDir, "outside", basename(realPath));
  }

  private currentContentOf(realPath: string, stagedPath: string): string {
    if (existsSync(stagedPath)) {
      return readFileSync(stagedPath, "utf8");
    }
    if (existsSync(realPath)) {
      return readFileSync(realPath, "utf8");
    }
    return "";
  }
}

function sliceLines(content: string, line: number | null, limit: number | null): string {
  if (line === null && limit === null) {
    return content;
  }
  const lines = content.split("\n");
  const start = line === null ? 0 : line - 1;
  const end = limit === null ? lines.length : start + limit;
  return lines.slice(start, end).join("\n");
}

function computeLineDiff(oldText: string, newText: string): string[] {
  const oldLines = oldText.split("\n");
  const newLines = newText.split("\n");
  const changes: string[] = [];
  const total = Math.max(oldLines.length, newLines.length);
  for (let index = 0; index < total; index++) {
    const before = index < oldLines.length ? oldLines[index] : undefined;
    const after = index < newLines.length ? newLines[index] : undefined;
    if (before === after) {
      continue;
    }
    if (before !== undefined) {
      changes.push(`- ${before}`);
    }
    if (after !== undefined) {
      changes.push(`+ ${after}`);
    }
  }
  return changes;
}

function logDiff(path: string, diffLines: string[]): void {
  console.log(`\n✏️ escrita interceptada em ${path}`);
  if (diffLines.length === 0) {
    console.log("   (conteúdo idêntico ao anterior)");
    return;
  }
  for (const line of diffLines) {
    console.log(`   ${line}`);
  }
}
