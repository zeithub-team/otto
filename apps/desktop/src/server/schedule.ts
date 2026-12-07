/**
 * Scheduled tasks: a prompt that a background agent (agents.ts) runs in a project
 * on a cron schedule. They run while otto is open; a run missed while it was
 * closed is not made up later.
 */
import { randomUUID } from 'crypto';
import type { Db } from './db';
import { startAgent } from './agents';

export interface Schedule {
  id: string;
  projectId: number;
  title: string;
  prompt: string;
  /** Five cron fields: minute hour day-of-month month day-of-week (0 = Sunday). */
  cron: string;
  model: string | null;
  enabled: boolean;
  lastRun: number | null;
  lastAgentId: string | null;
}

const KEY = 'schedules';

export function listSchedules(db: Db): Schedule[] {
  try {
    const data = JSON.parse(db.getSetting(KEY) || '[]');
    return Array.isArray(data) ? (data as Schedule[]) : [];
  } catch {
    return [];
  }
}

function saveAll(db: Db, list: Schedule[]): void {
  db.setSetting(KEY, list.length ? JSON.stringify(list) : '');
}

const RANGES: Array<[number, number]> = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];

/** Values of one cron field ("*", "5", "1-5", "*\/15", "1,3,5"), or null when it is invalid. */
function fieldValues(field: string, [min, max]: [number, number]): Set<number> | null {
  const out = new Set<number>();
  for (const part of field.split(',')) {
    const m = /^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/.exec(part.trim());
    if (!m) return null;
    let lo = min;
    let hi = max;
    if (m[1] !== '*') {
      const [a, b] = m[1].split('-').map(Number);
      lo = a;
      hi = b ?? (m[2] ? max : a);
    }
    const step = m[2] ? Number(m[2]) : 1;
    if (lo < min || hi > max || lo > hi || step < 1) return null;
    for (let v = lo; v <= hi; v += step) out.add(v);
  }
  return out;
}

/** Parsed cron expression, or null when it is not five valid fields. */
export function parseCron(cron: string): Set<number>[] | null {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const sets = fields.map((f, i) => fieldValues(f, RANGES[i]));
  if (sets.some((s) => s === null)) return null;
  if (sets[4]!.has(7)) sets[4]!.add(0); // 7 is Sunday too
  return sets as Set<number>[];
}

/** Does the cron expression fire at this minute (local time)? Day-of-month and day-of-week follow cron's OR rule. */
export function cronMatches(cron: string, d: Date): boolean {
  const s = parseCron(cron);
  if (!s) return false;
  const [mi, h, dom, mon, dow] = s;
  if (!mi.has(d.getMinutes()) || !h.has(d.getHours()) || !mon.has(d.getMonth() + 1)) return false;
  const domAny = dom.size === 31;
  const dowAny = dow.size >= 7;
  if (domAny && dowAny) return true;
  if (domAny) return dow.has(d.getDay());
  if (dowAny) return dom.has(d.getDate());
  return dom.has(d.getDate()) || dow.has(d.getDay());
}

/** Next time the expression fires after `from` (within a year), or null. */
export function nextRun(cron: string, from = new Date()): number | null {
  if (!parseCron(cron)) return null;
  const d = new Date(from);
  d.setSeconds(0, 0);
  for (let i = 0; i < 366 * 24 * 60; i++) {
    d.setMinutes(d.getMinutes() + 1);
    if (cronMatches(cron, d)) return d.getTime();
  }
  return null;
}

export function saveSchedule(db: Db, input: Partial<Schedule> & { projectId: number; prompt: string; cron: string }): Schedule {
  if (!parseCron(input.cron)) throw new Error('Invalid schedule: use five cron fields, e.g. "0 9 * * 1-5"');
  if (!input.prompt.trim()) throw new Error('Prompt cannot be empty');
  if (!db.getProject(input.projectId)) throw new Error('Project not found');
  const list = listSchedules(db);
  const old = input.id ? list.find((s) => s.id === input.id) : undefined;
  const item: Schedule = {
    id: old?.id ?? randomUUID(),
    projectId: input.projectId,
    title: (input.title ?? '').trim() || input.prompt.trim().slice(0, 60),
    prompt: input.prompt.trim(),
    cron: input.cron.trim(),
    model: input.model ?? null,
    enabled: input.enabled ?? true,
    lastRun: old?.lastRun ?? null,
    lastAgentId: old?.lastAgentId ?? null,
  };
  saveAll(db, old ? list.map((s) => (s.id === item.id ? item : s)) : [...list, item]);
  return item;
}

export function deleteSchedule(db: Db, id: string): void {
  saveAll(db, listSchedules(db).filter((s) => s.id !== id));
}

/** Start the schedule's agent now. */
export function runSchedule(deps: { db: Db; workspaceRoot: string }, id: string): Schedule {
  const list = listSchedules(deps.db);
  const item = list.find((s) => s.id === id);
  if (!item) throw new Error('Schedule not found');
  const run = startAgent(deps, { projectId: item.projectId, prompt: item.prompt, title: item.title, model: item.model, origin: { kind: 'agents', label: `Расписание «${item.title}»` } });
  item.lastRun = Date.now();
  item.lastAgentId = run.id;
  saveAll(deps.db, list);
  return item;
}

/** Check every half minute; each schedule fires at most once per matching minute. */
export function startScheduler(deps: { db: Db; workspaceRoot: string }): () => void {
  const tick = (): void => {
    const now = new Date();
    const minute = Math.floor(now.getTime() / 60_000);
    for (const s of listSchedules(deps.db)) {
      if (!s.enabled || !cronMatches(s.cron, now)) continue;
      if (s.lastRun !== null && Math.floor(s.lastRun / 60_000) === minute) continue;
      try {
        runSchedule(deps, s.id);
      } catch (exc) {
        console.warn(`[schedule] ${s.title}:`, exc instanceof Error ? exc.message : exc);
      }
    }
  };
  const timer = setInterval(tick, 30_000);
  timer.unref();
  return () => clearInterval(timer);
}
