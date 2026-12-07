/**
 * Project instructions and memory, added to the agent's system prompt.
 *
 * - Instructions: `OTTO.md` in the project root (or `.otto/OTTO.md`).
 * - Memory: short facts the agent keeps with the `remember` tool or the user
 *   writes in Settings. Project memory lives in `<project>/.otto/memory.md`,
 *   memory for every project in `<data>/memory.md`. One fact per line, "- ".
 */
import * as fs from 'fs';
import * as path from 'path';

let dataDir = '';
export function configureMemory(opts: { dataDir: string }): void {
  dataDir = opts.dataDir;
}

const INSTRUCTION_FILES = ['OTTO.md', path.join('.otto', 'OTTO.md')];
const MAX_INSTRUCTIONS = 20_000;
const MAX_FACTS = 60;

export const globalMemoryFile = (): string => path.join(dataDir, 'memory.md');
export const projectMemoryFile = (root: string): string => path.join(root, '.otto', 'memory.md');

function readText(file: string): string {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}

/** Facts of a memory file: its "- " lines (or any non-empty line). */
export function readFacts(file: string): string[] {
  return readText(file).split(/\r?\n/).map((l) => l.replace(/^\s*[-*]\s+/, '').trim()).filter((l) => l && !l.startsWith('#'));
}

function writeFacts(file: string, facts: string[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, facts.length ? facts.map((f) => `- ${f}`).join('\n') + '\n' : '', 'utf8');
}

/** Add a fact (no duplicates; the oldest go once there are too many). */
export function remember(file: string, fact: string): string {
  const clean = fact.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!clean) return "Usage: remember requires 'fact'";
  const facts = readFacts(file).filter((f) => f.toLowerCase() !== clean.toLowerCase());
  facts.push(clean);
  writeFacts(file, facts.slice(-MAX_FACTS));
  return `Remembered: ${clean}`;
}

/** Remove the facts that contain `text`. */
export function forget(file: string, text: string): string {
  const needle = text.trim().toLowerCase();
  if (!needle) return "Usage: forget requires 'text'";
  const facts = readFacts(file);
  const kept = facts.filter((f) => !f.toLowerCase().includes(needle));
  if (kept.length === facts.length) return 'Nothing matched';
  writeFacts(file, kept);
  return `Forgot ${facts.length - kept.length} fact(s)`;
}

/** Instruction files of the project, in the order they are read. */
export function instructionFiles(root: string): string[] {
  return INSTRUCTION_FILES.map((f) => path.join(root, f)).filter((f) => fs.existsSync(f));
}

/** System-prompt section with the project's instructions and both memories ('' when there is none). */
export function projectContext(root: string | null | undefined, opts: { instructions?: boolean } = {}): string {
  const parts: string[] = [];
  if (root && opts.instructions !== false) {
    let budget = MAX_INSTRUCTIONS;
    for (const file of instructionFiles(root)) {
      const text = readText(file).trim();
      if (!text || budget <= 0) continue;
      const cut = text.length > budget ? text.slice(0, budget) + '\n…(truncated)' : text;
      budget -= cut.length;
      parts.push(`ИНСТРУКЦИИ ПРОЕКТА (${path.relative(root, file).replace(/\\/g, '/')}) — следуй им:\n${cut}`);
    }
  }
  const facts = [...(dataDir ? readFacts(globalMemoryFile()) : []), ...(root ? readFacts(projectMemoryFile(root)) : [])];
  if (facts.length) {
    parts.push(
      'ПАМЯТЬ (факты о пользователе и проекте из прошлых чатов):\n' +
        facts.map((f) => `- ${f}`).join('\n') +
        '\nУзнал устойчивый факт (предпочтение, решение, договорённость) — сохрани его инструментом remember; устаревший убери через forget.',
    );
  } else if (root) {
    parts.push('ПАМЯТЬ: пока пуста. Узнал устойчивый факт о пользователе или проекте (предпочтение, решение) — сохрани инструментом remember.');
  }
  return parts.join('\n\n');
}

/** The `remember` / `forget` tools. Returns null for other tool names. */
export function runMemoryTool(root: string, name: string, params: Record<string, unknown>): string | null {
  if (name !== 'remember' && name !== 'forget') return null;
  const scope = params.scope === 'global' ? 'global' : 'project';
  if (scope === 'global' && !dataDir) return 'Global memory is not available';
  const file = scope === 'global' ? globalMemoryFile() : projectMemoryFile(root);
  return name === 'remember' ? remember(file, String(params.fact ?? '')) : forget(file, String(params.text ?? ''));
}
