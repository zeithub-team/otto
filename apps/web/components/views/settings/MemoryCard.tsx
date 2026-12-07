'use client';

import { useEffect, useState } from 'react';
import { Brain, Check } from 'lucide-react';
import { fetchMemory, saveMemory } from '../../../lib/api';
import { useT } from '../../../lib/i18n';

/** Settings → Agent: the facts otto keeps for every project (project facts live in .otto/memory.md). */
export function MemoryCard() {
  const { t } = useT();
  const [text, setText] = useState('');
  const [saved, setSaved] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { void fetchMemory().then((v) => { setText(v); setSaved(v); }).catch((e) => setError(String(e))); }, []);

  const save = async () => {
    setError(null);
    try { await saveMemory(text); setSaved(text); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <div className="mt-6 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4">
      <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]"><Brain size={14} className="text-[var(--accent)]" /> {t('mem.title')}</div>
      <div className="mt-1 text-xs text-[var(--text-muted)]">{t('mem.hint')}</div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        placeholder={t('mem.placeholder')}
        className="mt-3 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-tertiary)] p-2 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
      />
      <div className="mt-2 flex items-center gap-2">
        <button onClick={() => void save()} disabled={text === saved} className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] text-xs font-semibold disabled:opacity-40">{t('common.save')}</button>
        {text === saved && saved && <span className="flex items-center gap-1 text-xs text-[var(--text-muted)]"><Check size={12} /> {t('mem.saved')}</span>}
        {error && <span className="text-xs text-[var(--error)]">{error}</span>}
      </div>
    </div>
  );
}
