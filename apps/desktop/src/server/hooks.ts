/**
 * Project hooks: your own commands otto runs around the agent's work, read from
 * `<project>/.otto/hooks.json`:
 *
 *   {
 *     "afterEdit": ["npx eslint --fix {file}"],   // after the agent writes a file; {file} = its path
 *     "afterRun":  ["npm test"]                    // when an agent run finishes
 *   }
 *
 * The output of a failing afterEdit hook goes back to the agent with the tool
 * result, so it fixes what the linter or formatter found.
 */
import * as fs from 'fs';
import * as path from 'path';
import { spawnSync } from 'child_process';

export type HookEvent = 'afterEdit' | 'afterRun';

export interface HookResult { command: string; ok: boolean; output: string }

export const hooksFile = (root: string): string => path.join(root, '.otto', 'hooks.json');

export function readHooks(root: string): Partial<Record<HookEvent, string[]>> {
  try {
    const data = JSON.parse(fs.readFileSync(hooksFile(root), 'utf8')) as Record<string, unknown>;
    const pick = (v: unknown): string[] => (Array.isArray(v) ? v.filter((c): c is string => typeof c === 'string' && c.trim() !== '') : typeof v === 'string' && v.trim() ? [v] : []);
    return { afterEdit: pick(data.afterEdit), afterRun: pick(data.afterRun) };
  } catch {
    return {};
  }
}

/** Run the hooks of an event in the project folder (60 s each). */
export function runHooks(root: string, event: HookEvent, vars: { file?: string } = {}): HookResult[] {
  const commands = readHooks(root)[event] ?? [];
  return commands.map((raw) => {
    const command = raw.replace(/\{file\}/g, vars.file ? JSON.stringify(vars.file) : '');
    const r = spawnSync(command, { cwd: root, shell: true, encoding: 'utf8', timeout: 60_000, windowsHide: true });
    const output = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().slice(-4000);
    return { command, ok: r.status === 0 && !r.error, output: r.error ? `${r.error.message}\n${output}` : output };
  });
}

/** Text to add to a write tool's result: only failing afterEdit hooks, so the agent can fix them. */
export function afterEditNote(root: string, rel: string): string {
  const failed = runHooks(root, 'afterEdit', { file: rel }).filter((h) => !h.ok);
  if (!failed.length) return '';
  return '\n\nHOOK FAILED (.otto/hooks.json afterEdit) — fix this:\n' + failed.map((h) => `$ ${h.command}\n${h.output}`).join('\n\n');
}
