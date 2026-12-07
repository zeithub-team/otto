'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Loader2, Play, Plus, Trash2 } from 'lucide-react';
import type { Project } from '../../types';
import { deleteSchedule, fetchSchedules, runScheduleNow, saveSchedule, type Schedule } from '../../lib/api';
import { useT } from '../../lib/i18n';

const PRESETS: Array<{ id: string; cron: string }> = [
  { id: 'hourly', cron: '0 * * * *' },
  { id: 'daily', cron: '0 9 * * *' },
  { id: 'weekdays', cron: '0 9 * * 1-5' },
  { id: 'weekly', cron: '0 9 * * 1' },
];

/** Agents view: prompts a background agent runs on a schedule while otto is open. */
export function SchedulesCard({ project, all }: { project: Project | null; all: boolean }) {
  const { t, locale } = useT();
  const [items, setItems] = useState<Schedule[]>([]);
  const [prompt, setPrompt] = useState('');
  const [cron, setCron] = useState(PRESETS[2].cron);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => { void fetchSchedules().then(setItems).catch(() => undefined); }, []);
  useEffect(() => { load(); const id = setInterval(load, 30_000); return () => clearInterval(id); }, [load]);

  const visible = items.filter((s) => all || s.projectId === project?.id);
  const preset = PRESETS.find((p) => p.cron === cron)?.id ?? 'custom';
  const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' }) : '—');

  const add = async () => {
    if (!project || !prompt.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await saveSchedule({ project_id: project.id, prompt, cron });
      setPrompt('');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    load();
  };

  return (
    <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-3 space-y-2">
      <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
        <CalendarClock size={15} className="text-[var(--accent)]" /> {t('sch.title')}
      </div>
      <p className="text-[11px] text-[var(--text-muted)]">{t('sch.hint')}</p>

      {project && (
        <div className="space-y-2">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={2}
            placeholder={t('sch.placeholder')}
            className="w-full rounded-lg bg-[var(--bg-primary)] border border-[var(--border-color)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent)]/50 resize-none"
          />
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={preset}
              onChange={(e) => { const p = PRESETS.find((x) => x.id === e.target.value); if (p) setCron(p.cron); }}
              className="rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 py-1.5 text-xs"
            >
              {PRESETS.map((p) => <option key={p.id} value={p.id}>{t(`sch.${p.id}`)}</option>)}
              <option value="custom">{t('sch.custom')}</option>
            </select>
            <input
              value={cron}
              onChange={(e) => setCron(e.target.value)}
              title={t('sch.cronHint')}
              className="w-32 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)] px-2 py-1.5 font-mono text-xs"
            />
            <button onClick={() => void add()} disabled={!prompt.trim() || busy} className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] text-xs font-medium disabled:opacity-40">
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} {t('sch.add')}
            </button>
          </div>
        </div>
      )}
      {error && <div className="text-xs text-[var(--error)]">{error}</div>}

      {visible.length > 0 && (
        <ul className="divide-y divide-[var(--border-color)] border-t border-[var(--border-color)]">
          {visible.map((s) => (
            <li key={s.id} className="flex items-center gap-2 py-2 text-xs">
              <input type="checkbox" checked={s.enabled} title={t('sch.enabled')}
                onChange={(e) => void act(() => saveSchedule({ id: s.id, project_id: s.projectId, title: s.title, prompt: s.prompt, cron: s.cron, model: s.model, enabled: e.target.checked }))} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[var(--text-primary)]">{s.title}</div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  <span className="font-mono">{s.cron}</span> · {t('sch.next')} {when(s.nextRun)} · {t('sch.last')} {when(s.lastRun)}
                </div>
              </div>
              <button onClick={() => void act(() => runScheduleNow(s.id))} title={t('sch.runNow')} className="p-1 text-[var(--text-muted)] hover:text-[var(--accent)]"><Play size={13} /></button>
              <button onClick={() => void act(() => deleteSchedule(s.id))} title={t('common.delete')} className="p-1 text-[var(--text-muted)] hover:text-[var(--error)]"><Trash2 size={13} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
