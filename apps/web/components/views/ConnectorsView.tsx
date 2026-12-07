'use client';

import { useCallback, useEffect, useState } from 'react';
import { Cable, Check, ExternalLink, KeyRound, Loader2, Plug, RefreshCw, Trash2, TriangleAlert } from 'lucide-react';
import type { Project } from '../../types';
import { fetchConnectors, fetchEnvStatus, installTool, removeConnector, saveConnector, testConnector, type ConnectorInfo, type ToolStatus } from '../../lib/api';
import { useT } from '../../lib/i18n';

const GROUPS: Array<ConnectorInfo['group']> = ['design', 'tasks', 'docs', 'dev', 'custom'];

const BRAND_MARKS: Record<string, { label: string; color: string; glyph: string }> = {
  figma: { label: 'Figma', color: '#F24E1E', glyph: 'F' },
  miro: { label: 'Miro', color: '#FFD02F', glyph: 'M' },
  jira: { label: 'Jira', color: '#2684FF', glyph: 'J' },
  linear: { label: 'Linear', color: '#8B7CFF', glyph: 'L' },
  asana: { label: 'Asana', color: '#F06A6A', glyph: 'A' },
  trello: { label: 'Trello', color: '#1675E0', glyph: 'T' },
  notion: { label: 'Notion', color: '#F5F5F5', glyph: 'N' },
  confluence: { label: 'Confluence', color: '#2684FF', glyph: 'C' },
  slack: { label: 'Slack', color: '#36C5F0', glyph: 'S' },
  github: { label: 'GitHub', color: '#F0F3F6', glyph: 'GH' },
  gitlab: { label: 'GitLab', color: '#FC6D26', glyph: 'GL' },
  sentry: { label: 'Sentry', color: '#8B6CEF', glyph: 'S' },
  supabase: { label: 'Supabase', color: '#3ECF8E', glyph: 'S' },
};

/** Outside services for the models (MCP, by access token). */
export function ConnectorsView({ project }: { project: Project | null }) {
  const { t } = useT();
  const [connectors, setConnectors] = useState<ConnectorInfo[]>([]);
  const [open, setOpen] = useState<string | null>(null);

  const refresh = useCallback(async () => setConnectors(await fetchConnectors()), []);
  useEffect(() => { void refresh(); }, [refresh]);

  const connected = connectors.filter((c) => c.connected).length;

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-4xl px-6 py-6">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h1 className="mb-1 flex items-center gap-2 text-lg font-semibold text-[var(--text-primary)]"><Cable size={18} className="text-[var(--accent)]" />{t('conn.title')}</h1>
            <p className="text-xs text-[var(--text-muted)]">{t('conn.subtitle2')}</p>
          </div>
          <button type="button" onClick={() => void refresh()} title={t('conn.refresh')} className="rounded-lg border border-[var(--border-color)] p-2 text-[var(--text-secondary)] hover:text-[var(--accent)]"><RefreshCw size={14} /></button>
        </div>

        <p className="mb-5 rounded-lg border border-[var(--border-color)] bg-[var(--bg-secondary)] px-3 py-2 text-xs leading-relaxed text-[var(--text-secondary)]">
          {t('conn.how')} {connected > 0 && <span className="text-[var(--accent)]">{t('conn.connectedCount').replace('{n}', String(connected))}</span>}
        </p>

        {GROUPS.map((g) => {
          const items = connectors.filter((c) => c.group === g);
          if (!items.length) return null;
          return (
            <section key={g} className="mb-6">
              <h2 className="mb-2 text-xs uppercase tracking-wider text-[var(--text-muted)]">{t(`conn.group.${g}`)}</h2>
                  <div className="grid items-start gap-3 sm:grid-cols-2">
                {items.map((c) => (
                  <ConnectorCard key={c.id} c={c} open={open === c.id} onToggle={() => setOpen(open === c.id ? null : c.id)} onChanged={(next) => setConnectors((all) => all.map((x) => (x.id === next.id ? next : x)))} onRefresh={refresh} />
                ))}
              </div>
            </section>
          );
        })}

        <h2 className="mb-2 text-xs uppercase tracking-wider text-[var(--text-muted)]">{t('conn.group.tools')}</h2>
      </div>
    </div>
  );
}

function ConnectorCard({ c, open, onToggle, onChanged, onRefresh }: { c: ConnectorInfo; open: boolean; onToggle: () => void; onChanged: (c: ConnectorInfo) => void; onRefresh: () => Promise<void> }) {
  const { t } = useT();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<'' | 'save' | 'test' | 'remove'>('');
  const [error, setError] = useState('');

  useEffect(() => { if (open) setValues(Object.fromEntries(c.fields.filter((f) => !f.secret).map((f) => [f.key, f.value ?? '']))); }, [open, c.fields]);

  const run = async (kind: 'save' | 'test' | 'remove') => {
    setBusy(kind); setError('');
    try {
      if (kind === 'save') onChanged(await saveConnector(c.id, values));
      else if (kind === 'test') { const r = await testConnector(c.id); if (r.error) setError(r.error); await onRefresh(); }
      else { await removeConnector(c.id); await onRefresh(); onToggle(); }
    } catch (exc) { setError(exc instanceof Error ? exc.message : String(exc)); }
    finally { setBusy(''); }
  };

  const shownError = error || (c.connected ? c.error : '');
  return (
    <div className={`rounded-xl border bg-[var(--bg-secondary)] p-3 ${c.connected && !c.error ? 'border-[var(--accent)]/40' : 'border-[var(--border-color)]'}`}>
      <button type="button" onClick={onToggle} className="flex w-full items-start gap-3 text-left">
        <ConnectorMark id={c.id} name={c.name} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-[var(--text-primary)]">{c.name}</span>
            {c.connected && !c.error && <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)]/15 px-2 py-0.5 text-[10px] text-[var(--accent)]"><Check size={10} />{t('conn.on')} · {t('conn.tools').replace('{n}', String(c.tools))}</span>}
            {c.connected && c.error && <span className="inline-flex items-center gap-1 rounded-full bg-[var(--error)]/15 px-2 py-0.5 text-[10px] text-[var(--error)]"><TriangleAlert size={10} />{t('conn.failed')}</span>}
          </span>
          <span className="mt-0.5 block text-xs leading-snug text-[var(--text-muted)]">{c.description}</span>
        </span>
      </button>

      {open && (
        <div className="mt-3 space-y-2 border-t border-[var(--border-color)] pt-3">
          <a href={c.tokenUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-[var(--accent)] hover:underline"><KeyRound size={12} />{c.group === 'custom' ? t('conn.findServers') : t('conn.getToken')}<ExternalLink size={11} /></a>
          {c.fields.map((f) => (
            <label key={f.key} className="block">
              <span className="mb-0.5 block text-[11px] text-[var(--text-secondary)]">{f.label}{f.optional ? ` (${t('conn.optional')})` : ''}</span>
              <input
                type={f.secret ? 'password' : 'text'}
                value={values[f.key] ?? ''}
                placeholder={f.secret && f.set ? t('conn.keepSecret') : f.placeholder ?? ''}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
            </label>
          ))}
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="button" disabled={Boolean(busy)} onClick={() => void run('save')} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-medium text-[var(--on-accent)] disabled:opacity-50">
              {busy === 'save' ? <Loader2 size={12} className="animate-spin" /> : <Plug size={12} />}{busy === 'save' ? t('conn.connecting') : c.connected ? t('conn.save') : t('conn.connect')}
            </button>
            {c.connected && <button type="button" disabled={Boolean(busy)} onClick={() => void run('test')} className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-color)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--accent)] disabled:opacity-50">{busy === 'test' ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}{t('conn.test')}</button>}
            {c.connected && <button type="button" disabled={Boolean(busy)} onClick={() => void run('remove')} className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-color)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--error)] disabled:opacity-50"><Trash2 size={12} />{t('conn.disconnect')}</button>}
          </div>
          {busy === 'save' && <p className="text-[11px] text-[var(--text-muted)]">{t('conn.firstRun')}</p>}
          {shownError && <p role="alert" className="whitespace-pre-wrap rounded-lg border border-[var(--error)]/30 bg-[var(--error)]/10 px-2.5 py-1.5 text-[11px] text-[var(--error)]">{shownError}</p>}
        </div>
      )}
    </div>
  );
}

function ConnectorMark({ id, name }: { id: string; name: string }) {
  const mark = BRAND_MARKS[id];
  if (!mark) {
    return <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-[var(--border-color)] bg-[var(--bg-tertiary)] text-[var(--accent)] shadow-sm"><Plug size={17} /></span>;
  }
  return (
    <span
      aria-label={`${name} logo`}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/10 shadow-sm"
      style={{ backgroundColor: mark.color, color: ['#FFD02F', '#F5F5F5', '#F0F3F6'].includes(mark.color) ? '#17191D' : '#FFFFFF' }}
    >
      <span className={`font-bold tracking-tight ${mark.glyph.length > 1 ? 'text-[10px]' : 'text-base'}`}>{mark.glyph}</span>
    </span>
  );
}

