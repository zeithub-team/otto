'use client';

import { useEffect, useRef, useState } from 'react';
import type { Project, ViewType } from '../../types';
import {
  Plus, MessageSquare, FolderOpen, Puzzle, ChevronDown, Code2, Boxes, Database,
  Folder, Settings2, ListTodo, SquareTerminal, Trash2, Pencil, Cpu, Maximize2, Minimize2, Bot, Loader2, MonitorSmartphone, Server,
} from 'lucide-react';
import { Logo } from '../brand/Logo';
import { PluginBar } from '../plugins/PluginBar';
import { AccountMenu } from './AccountMenu';
import { BranchMenu } from './BranchMenu';
import type { Account, Chat } from '../../types';
import { useServiceSummary } from '../../hooks/useServiceSummary';
import { useAgentCounts } from '../../hooks/useAgentCounts';
import { useT } from '../../lib/i18n';

interface HeaderProps {
  /** The agent is working: the Chat tab pulses and a progress line runs under the header. */
  busy?: boolean;
  currentView: ViewType;
  onViewChange: (view: ViewType) => void;
  isConnected: boolean;
  selectedProject: Project | null;
  onNewChat: () => void;
  onDeleteProject?: (projectId: number) => void;
  onEditProject?: (project: Project) => void;
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
  accounts?: Account[];
  activeAccountId?: number;
  onSelectAccount?: (id: number) => void;
  onAddAccount?: () => void;
  onCloneRepo?: () => void;
  onDeleteAccount?: (id: number) => void;
  /** Unfinished tasks of the project: a number on the Chat tab. */
  taskCount?: number;
  /** A task is being carried out right now: the Chat tab glows. */
  tasksRunning?: boolean;
  /** The tasks panel on the right is open. */
  tasksOpen?: boolean;
  onToggleTasks?: () => void;
  chats?: Chat[];
  selectedChatId?: number | null;
  onSelectChat?: (id: number) => void;
  terminalOpen?: boolean;
  onToggleTerminal?: () => void;
}

export function Header({
  busy = false,
  currentView,
  onViewChange,
  isConnected,
  selectedProject,
  onNewChat,
  onDeleteProject,
  onEditProject,
  focusMode,
  onToggleFocusMode,
  accounts,
  activeAccountId,
  onSelectAccount,
  onAddAccount,
  onCloneRepo,
  onDeleteAccount,
  taskCount = 0,
  tasksRunning = false,
  tasksOpen = false,
  onToggleTasks,
  chats = [],
  selectedChatId,
  onSelectChat,
  terminalOpen = false,
  onToggleTerminal,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  // numbers on Agents (running / all agents of the project) and Services (running / declared services)
  const svc = useServiceSummary()[String(selectedProject?.id ?? '')];
  const agents = useAgentCounts(selectedProject?.id);
  const counter = (id: ViewType): { text: string; live: boolean; title: string } | null => {
    if (id === 'services' && svc?.total) {
      return { text: `${svc.running}/${svc.total}`, live: svc.running > 0, title: t('svc.badge', { running: svc.running, total: svc.total, list: svc.services.map((x) => `${x.name}: ${x.state}`).join(', ') }) };
    }
    if (id === 'agents' && agents.total) {
      return { text: agents.running ? String(agents.running) : String(agents.total), live: agents.running > 0, title: t('agents.badge', { running: agents.running, total: agents.total }) };
    }
    return null;
  };
  const menuRef = useRef<HTMLDivElement>(null);
  const { t } = useT();

  // top bar keeps the everyday views; the rest live in the sidebar (see Sidebar.tsx)
  const navItems: { id: ViewType; label: string; icon: typeof MessageSquare }[] = [
    { id: 'chat', label: t('nav.chat'), icon: MessageSquare },
    { id: 'project', label: t('nav.files'), icon: FolderOpen },
    { id: 'data', label: t('nav.data'), icon: Database },
    { id: 'ssh', label: t('nav.ssh'), icon: Server },
    { id: 'agents', label: t('nav.agents'), icon: Bot },
    { id: 'services', label: t('nav.services'), icon: Boxes },
  ];

  // Close the project menu on outside click / Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const go = (view: ViewType) => {
    setMenuOpen(false);
    onViewChange(view);
  };

  const winCtl = typeof window !== 'undefined' ? (window as unknown as { ottoDesktop?: { windowControl?: (a: string) => void } }).ottoDesktop?.windowControl : undefined;

  return (
    <header
      className="otto-drag relative z-30 h-11 min-w-0 border-b border-[var(--border-color)] flex items-center justify-between gap-3 pl-4 pr-2 bg-[var(--bg-primary)]"
      onMouseDown={(e) => { if (winCtl && e.button === 0 && e.target === e.currentTarget || (e.target as HTMLElement).dataset?.drag) winCtl?.('drag'); }}
      onDoubleClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).dataset?.drag) winCtl?.('max'); }}
    >
      {busy && <span className="busy-line" aria-hidden="true" />}
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden" data-drag="1">
        <span className="scale-[0.8] origin-left"><Logo /></span>
        <span className="text-[var(--border-color)]">/</span>

        {/* Project switcher */}
        {selectedProject && (
          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[13px] max-w-[260px] transition-colors ${
                menuOpen ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
              title={t('sb.projectMenu')}
            >
              <FolderOpen size={14} className="shrink-0" />
              <span className="truncate">{selectedProject.name}</span>
              <ChevronDown size={13} className={`shrink-0 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
            </button>

            {menuOpen && (
              <div className="absolute left-0 top-full z-40 mt-1.5 w-72 overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-1.5 shadow-2xl animate-fade-in">
                <div className="px-3 pb-2 pt-1.5">
                  <div className="truncate text-[14px] font-medium text-[var(--text-primary)]">{selectedProject.name}</div>
                  <div className="truncate font-mono text-[10px] text-[var(--text-muted)]" title={selectedProject.path}>{selectedProject.path}</div>
                </div>

                <div className="px-3 pb-1 pt-2 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">{t('hd.chats')}</div>
                <button onClick={() => { setMenuOpen(false); onNewChat(); }} className="w-full flex items-center gap-2.5 px-3 h-8 rounded-lg text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors !text-[var(--accent)]">
                  <Plus size={14} />{t('sidebar.newChat')}
                </button>
                <div className="max-h-56 overflow-y-auto">
                  {[...chats].sort((x, y) => y.updated_at - x.updated_at).slice(0, 8).map((c) => (
                    <button key={c.id} onClick={() => { setMenuOpen(false); onSelectChat?.(c.id); onViewChange('chat'); }} className={`w-full flex items-center gap-2.5 px-3 h-8 rounded-lg text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors ${c.id === selectedChatId ? '!bg-[var(--bg-active)] !text-[var(--text-primary)]' : ''}`}>
                      <MessageSquare size={14} className={`shrink-0 ${c.id === selectedChatId ? 'text-[var(--accent)]' : ''}`} />
                      <span className="truncate">{c.title}</span>
                    </button>
                  ))}
                </div>

                <div className="my-1.5 h-px bg-[var(--border-color)]" />
                <div className="px-3 pb-1 text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">{t('hd.project')}</div>
                <button onClick={() => go('project')} className="w-full flex items-center gap-2.5 px-3 h-8 rounded-lg text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"><FolderOpen size={14} />{t('sb.openFiles')}</button>
                <button onClick={() => { setMenuOpen(false); onEditProject?.(selectedProject); }} className="w-full flex items-center gap-2.5 px-3 h-8 rounded-lg text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"><Pencil size={14} />{t('sb.editProject')}</button>

                <div className="my-1.5 h-px bg-[var(--border-color)]" />
                <button onClick={() => { setMenuOpen(false); onDeleteProject?.(selectedProject.id); }} className="w-full flex items-center gap-2.5 px-3 h-8 rounded-lg text-[13px] text-[var(--error)] hover:bg-[var(--error)]/10 transition-colors">
                  <Trash2 size={14} />{t('sb.deleteProject')}
                </button>
              </div>
            )}
          </div>
        )}

        {selectedProject && <BranchMenu projectId={selectedProject.id} />}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {/* plugins the user switched on (Plugins tab) */}
        <PluginBar />
        <span className="mx-0.5 h-5 w-px bg-[var(--border-color)]" />
        {accounts && (
          <AccountMenu
            compact
            accounts={accounts}
            activeId={activeAccountId ?? 0}
            onSelect={(id) => onSelectAccount?.(id)}
            onAddAccount={() => onAddAccount?.()}
            onCloneRepo={() => onCloneRepo?.()}
            onDeleteAccount={(id) => onDeleteAccount?.(id)}
          />
        )}
        {winCtl && (
          <div className="flex items-center ml-1 -mr-2">
            <button className="win-btn" title={t('win.min')} onClick={() => winCtl('min')}><svg width="10" height="10"><path d="M0 5h10" stroke="currentColor" /></svg></button>
            <button className="win-btn" title={t('win.max')} onClick={() => winCtl('max')}><svg width="10" height="10"><rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" /></svg></button>
            <button className="win-btn close" title={t('win.close')} onClick={() => winCtl('close')}><svg width="10" height="10"><path d="M0 0l10 10M10 0L0 10" stroke="currentColor" /></svg></button>
          </div>
        )}
      </div>
    </header>
  );
}

function HeaderIcon({ active, onClick, title, children }: { active?: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button onClick={onClick} title={title} aria-label={title}
      className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${active ? 'bg-[var(--accent-glow)] text-[var(--accent)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'}`}>
      {children}
    </button>
  );
}

/** A labelled header toggle (Tasks, Focus). */
function PillButton({ active, onClick, title, children }: { active?: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`relative flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg px-1.5 text-[11px] transition-colors ${active ? 'bg-[var(--accent-glow)] text-[var(--accent)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'}`}
    >
      {children}
    </button>
  );
}
