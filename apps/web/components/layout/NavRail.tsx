'use client';

import {
  MessageSquare, FolderOpen, Database, Server, Bot, Boxes, Loader2, MonitorSmartphone, SquareTerminal, ListTodo, Code2,
} from 'lucide-react';
import type { ViewType } from '../../types';
import { useServiceSummary } from '../../hooks/useServiceSummary';
import { useAgentCounts } from '../../hooks/useAgentCounts';
import { useT } from '../../lib/i18n';

interface NavRailProps {
  currentView: ViewType;
  onViewChange: (view: ViewType) => void;
  projectId?: number;
  /** The agent is working: the Chat icon spins. */
  busy?: boolean;
  /** Unfinished tasks of the project: a number on Chat. */
  taskCount?: number;
  tasksRunning?: boolean;
  terminalOpen?: boolean;
  onToggleTerminal?: () => void;
  tasksOpen?: boolean;
  onToggleTasks?: () => void;
  focusMode?: boolean;
  onToggleFocus?: () => void;
}

/** The project's sections, a column on the right edge (the projects are on the left; app-wide pages are at the bottom of the sidebar). */
export function NavRail({ currentView, onViewChange, projectId, busy = false, taskCount = 0, tasksRunning = false, terminalOpen, onToggleTerminal, tasksOpen, onToggleTasks, focusMode, onToggleFocus }: NavRailProps) {
  const { t } = useT();
  const svc = useServiceSummary()[String(projectId ?? '')];
  const agents = useAgentCounts(projectId);

  const badge = (id: ViewType): { text: string; live: boolean } | null => {
    if (id === 'chat' && taskCount > 0) return { text: taskCount > 99 ? '99+' : String(taskCount), live: tasksRunning };
    if (id === 'services' && svc?.total) return { text: String(svc.running || svc.total), live: svc.running > 0 };
    if (id === 'agents' && agents.total) return { text: String(agents.running || agents.total), live: agents.running > 0 };
    return null;
  };

  const work: Array<{ id: ViewType; label: string; icon: typeof MessageSquare }> = [
    { id: 'chat', label: t('nav.chat'), icon: MessageSquare },
    { id: 'preview', label: t('nav.preview'), icon: MonitorSmartphone },
    { id: 'project', label: t('nav.files'), icon: FolderOpen },
    { id: 'data', label: t('nav.data'), icon: Database },
    { id: 'ssh', label: t('nav.ssh'), icon: Server },
    { id: 'agents', label: t('nav.agents'), icon: Bot },
    { id: 'services', label: t('nav.services'), icon: Boxes },
  ];

  const item = ({ id, label, icon: Icon }: (typeof work)[number]) => {
    const active = currentView === id;
    const b = badge(id);
    return (
      <button
        key={id}
        type="button"
        onClick={() => onViewChange(id)}
        title={label}
        aria-label={label}
        className={`rail-item group relative flex w-full flex-col items-center gap-1 rounded-xl py-2 transition-colors ${
          active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
        }`}
      >
        {active && <span className="absolute right-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-l-full bg-[var(--accent)]" />}
        <span className={`relative flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${active ? 'bg-[var(--accent-glow)]' : 'group-hover:bg-[var(--bg-hover)]'}`}>
          {busy && id === 'chat' ? <Loader2 size={18} className="animate-spin" /> : <Icon size={18} />}
          {b && (
            <span className={`absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold leading-none ${b.live ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'bg-[var(--bg-active)] text-[var(--text-secondary)]'}`}>
              {b.text}
            </span>
          )}
        </span>
        <span className="max-w-[60px] truncate text-[10px] leading-none">{label}</span>
      </button>
    );
  };

  return (
    <nav className="flex w-[68px] shrink-0 flex-col items-center gap-0.5 border-l border-[var(--border-color)] bg-[var(--bg-primary)] px-1.5 py-2">
      {work.map(item)}
      <span className="flex-1" />
      {([
        [terminalOpen, onToggleTerminal, t('hd.terminal'), SquareTerminal, 0],
        [tasksOpen, onToggleTasks, t('hd.tasks'), ListTodo, taskCount],
        [focusMode, onToggleFocus, t('hd.focusShort'), Code2, 0],
      ] as const).map(([on, toggle, label, Icon, n]) => (
        <button
          key={label}
          type="button"
          onClick={() => toggle?.()}
          title={label}
          aria-label={label}
          className={`relative flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${on ? 'bg-[var(--accent-glow)] text-[var(--accent)]' : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'}`}
        >
          <Icon size={17} />
          {n > 0 && <span className={`absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold ${tasksRunning ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'bg-[var(--bg-active)] text-[var(--text-secondary)]'}`}>{n}</span>}
        </button>
      ))}
    </nav>
  );
}
