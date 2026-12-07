'use client';

import { useCallback, useEffect, useState } from 'react';
import { Copy, ExternalLink, Globe, RefreshCw, Smartphone, Trash2 } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { deleteSharedPage, fetchRemote, fetchShares, type RemoteStatus, type SharedPage } from '../../../lib/api';
import { useT } from '../../../lib/i18n';

const box = 'mt-6 rounded-xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-4';
const iconBtn = 'shrink-0 p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]';

function LinkRow({ url }: { url: string }) {
  const { t } = useT();
  return (
    <div className="mt-1.5 flex items-center gap-1.5">
      <code className="flex-1 min-w-0 truncate rounded bg-[var(--bg-tertiary)] px-2 py-1 text-[11px] text-[var(--text-secondary)]">{url}</code>
      <button title={t('rem.copy')} onClick={() => void navigator.clipboard.writeText(url)} className={iconBtn}><Copy size={13} /></button>
      <a title={t('rem.open')} href={url} target="_blank" rel="noreferrer" className={iconBtn}><ExternalLink size={13} /></a>
    </div>
  );
}

/** Home Wi‑Fi addresses first: 172.16–31.* is usually a virtual adapter (WSL, Hyper‑V, Docker). */
const rank = (u: string): number => (/\/\/192\.168\./.test(u) ? 0 : /\/\/10\./.test(u) ? 1 : /\/\/172\.(1[6-9]|2\d|3[01])\./.test(u) ? 3 : 2);
const byLan = (urls: string[]): string[] => [...urls].sort((a, b) => rank(a) - rank(b));

/** A QR code of the link, drawn as SVG (dark modules on white so phone cameras read it). */
function Qr({ url }: { url: string }) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  return <div className="shrink-0 rounded-xl bg-white p-2" dangerouslySetInnerHTML={{ __html: qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }) }} style={{ width: 168, height: 168 }} />;
}

/** Settings → Server: links for other devices and the pages shared by the agent. */
export function RemoteCard() {
  const { t } = useT();
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  const [shares, setShares] = useState<SharedPage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    fetchRemote().then(setStatus).catch((e) => setError(String(e)));
    fetchShares().then(setShares).catch((e) => setError(String(e)));
  }, []);
  useEffect(() => { load(); const id = setInterval(load, 4000); return () => clearInterval(id); }, [load]);

  return (
    <>
      <div className={box}>
        <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]"><Smartphone size={14} className="text-[var(--accent)]" /> {t('rem.title')}</div>
        <div className="mt-1 text-xs text-[var(--text-muted)]">{t('rem.hint')}</div>
        {error && <div className="mt-2 text-xs text-[var(--error)]">{error}</div>}
        {status?.enabled && !status.running && <div className="mt-2 text-xs text-[var(--error)]">{t('rem.failed', { port: status.port })}</div>}
        {status?.running && (status.urls.length ? (
          <div className="mt-3 flex flex-wrap items-start gap-4">
            <Qr url={byLan(status.urls)[0]} />
            <ol className="min-w-[220px] flex-1 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-[var(--text-secondary)]">
              <li>{t('rem.step0')}</li>
              <li>{t('rem.step1')}</li>
              <li>{t('rem.step2')}</li>
              <li>{t('rem.step3')}</li>
              <li className="text-[var(--text-muted)]">{t('rem.step4')}</li>
            </ol>
            <div className="w-full">{byLan(status.urls).map((u) => <LinkRow key={u} url={u} />)}</div>
          </div>
        ) : <div className="mt-2 text-xs text-[var(--text-muted)]">{t('rem.noNet')}</div>)}
        {status?.enabled && (
          <button onClick={() => void fetchRemote(true).then(setStatus)} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-color)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
            <RefreshCw size={12} /> {t('rem.rotate')}
          </button>
        )}
      </div>
      <div className={box}>
        <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]"><Globe size={14} className="text-[var(--accent)]" /> {t('shr.title')}</div>
        <div className="mt-1 text-xs text-[var(--text-muted)]">{t('shr.hint')}</div>
        {shares.length === 0 && <div className="mt-2 text-xs text-[var(--text-muted)]">{t('shr.empty')}</div>}
        {shares.map((p) => (
          <div key={p.id} className="mt-3 border-t border-[var(--border-color)] pt-2">
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <div className="truncate text-xs font-medium text-[var(--text-primary)]">{p.title}</div>
                <div className="truncate text-[11px] text-[var(--text-muted)]">{p.source}</div>
              </div>
              <button title={t('shr.remove')} onClick={() => void deleteSharedPage(p.id).then(load)} className={iconBtn}><Trash2 size={13} /></button>
            </div>
            {p.urls.map((u) => <LinkRow key={u} url={u} />)}
          </div>
        ))}
        {error && <div className="mt-2 text-xs text-[var(--error)]">{error}</div>}
      </div>
    </>
  );
}
