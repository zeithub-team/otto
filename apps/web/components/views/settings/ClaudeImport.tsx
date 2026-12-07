'use client';

import { useRef, useState } from 'react';
import { Loader2, RefreshCw, Upload } from 'lucide-react';
import { importClaudeExport, syncClaudeSessions } from '../../../lib/api';
import { useT } from '../../../lib/i18n';

/** Settings card: import a claude.ai data export as projects and chats. */
export function ClaudeImport({ accountId = 0, onImported }: { accountId?: number; onImported?: () => void }) {
  const { t } = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setNote(null);
    setError(null);
    try {
      const r = await importClaudeExport(file, accountId);
      setNote(t('sb.claudeImported', { projects: r.projects, chats: r.chats, messages: r.messages, skipped: r.skipped }));
      onImported?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const syncNow = async () => {
    setBusy(true);
    setNote(null);
    setError(null);
    try {
      const r = await syncClaudeSessions();
      setNote(t('set.claude.synced', { sessions: r.sessions, projects: r.projects, messages: r.messages }));
      onImported?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-6 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4">
      <div className="text-sm font-semibold text-[var(--text-primary)]">{t('sb.claudeImport')}</div>
      <div className="mt-1 text-xs text-[var(--text-muted)]">{t('sb.claudeImportHint')}</div>
      <input ref={input} type="file" accept=".zip,.json" className="hidden" onChange={(e) => void run(e.target.files?.[0])} />
      <button
        onClick={() => input.current?.click()}
        disabled={busy}
        className="mt-3 px-3 py-1.5 rounded-lg border border-[var(--border-color)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors inline-flex items-center gap-1.5"
      >
        {busy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
        {t('sb.claudeImportPick')}
      </button>
      <button
        onClick={() => void syncNow()}
        disabled={busy}
        className="mt-3 ml-2 px-3 py-1.5 rounded-lg border border-[var(--border-color)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-40 transition-colors inline-flex items-center gap-1.5"
      >
        <RefreshCw size={13} /> {t('set.claude.syncNow')}
      </button>
      {note && <div className="mt-2 text-xs text-[var(--accent)]">{note}</div>}
      {error && <div className="mt-2 text-xs text-[var(--error)]">{error}</div>}
    </div>
  );
}
