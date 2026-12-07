'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import type { Account, Project, ViewType } from '../../types';
import {
  Plus, Folder, FolderOpen, X, ChevronRight, Link2, FilePlus2,
  Clock, Star, MoreHorizontal, MessageSquare, Home, Trash2, Pencil,
  Settings as SettingsIcon, Folder as FolderIcon, BookOpen, Loader2, Search, ExternalLink, PanelLeftClose, PanelLeftOpen,
  Boxes, Puzzle, Cpu, Database, Server, Bot, Cable,
} from 'lucide-react';
import { FolderBrowser } from './FolderBrowser';
import type { Chat } from '../../types';
import { useConfirm } from '../ui/Confirm';
import { useT } from '../../lib/i18n';
import { matchHotkey } from '../../lib/keys';
import { fetchAccountOwners, fetchTemplates,type NewProjectOptions, type StarterTemplates } from '../../lib/api';

interface SidebarProps {
  projects: Project[];
  selectedProject: Project | null;
  onSelectProject: (project: Project) => void;
  onCreateProject: (name: string, folder?: string, options?: NewProjectOptions) => Promise<Project | void>;
  /** Organizations (Git accounts) a new project can be filed under. */
  accounts?: Account[];
  activeAccountId?: number;
  onDeleteProject: (projectId: number) => void;
  onViewChange: (view: ViewType) => void;
  onEditProject?: (project: Project) => void;
  // Chats of the selected project (hierarchy under it)
  chats?: Chat[];
  selectedChatId?: number;
  /** The selected chat has a running agent: its row shows a spinner. */
  busy?: boolean;
  onSelectChat?: (chatId: number) => void;
  onAddChat?: () => void;
  onRenameChat?: (chatId: number, title: string) => void;
  onDeleteChat?: (chatId: number) => void;
  /** The active view, to highlight the matching nav button. */
  currentView?: ViewType;
}

const STARRED_KEY = 'otto-starred-projects';
const RAIL_KEY = 'otto-sidebar-rail';

/** A stable colour per project name for its avatar tile. */
function avatarColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 48% 38%)`;
}

/** Compact "5m ago" in the UI language; `epoch` is in seconds (or milliseconds). */
function ago(epoch: number, locale: string): string {
  if (!epoch) return '';
  const ms = epoch > 1e12 ? epoch : epoch * 1000;
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  const ru = locale === 'ru';
  if (m < 1) return ru ? 'сейчас' : 'now';
  if (m < 60) return `${m} ${ru ? 'мин' : 'm'}`;
  if (m < 1440) return `${Math.round(m / 60)} ${ru ? 'ч' : 'h'}`;
  if (m < 1440 * 30) return `${Math.round(m / 1440)} ${ru ? 'д' : 'd'}`;
  return `${Math.round(m / (1440 * 30))} ${ru ? 'мес' : 'mo'}`;
}

function loadStarred(): number[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STARRED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function Sidebar({
  projects,
  selectedProject,
  onSelectProject,
  onCreateProject,
  accounts = [],
  activeAccountId = 0,
  onDeleteProject,
  onViewChange,
  onEditProject,
  chats = [],
  selectedChatId,
  busy = false,
  onSelectChat,
  onAddChat,
  onRenameChat,
  onDeleteChat,
  currentView,
}: SidebarProps) {
  const [isCreating, setIsCreating] = useState(false);
  // Projects whose chat list is folded; a click on the open project toggles it
  const [collapsed, setCollapsed] = useState<number[]>([]);
  const [newProjectName, setNewProjectName] = useState('');
  const [linkedFolder, setLinkedFolder] = useState<string | null>(null);
  const [isBrowsing, setIsBrowsing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [section, setSection] = useState<'recent' | 'starred'>('recent');
  const [starred, setStarred] = useState<number[]>([]);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [renamingChat, setRenamingChat] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);
  const confirm = useConfirm();
  const { t, locale } = useT();
  const [filter, setFilter] = useState('');
  // starter files for a new project
  const [templates, setTemplates] = useState<StarterTemplates | null>(null);
  const [gitignore, setGitignore] = useState('none');
  const [license, setLicense] = useState('none');
  const [holder, setHolder] = useState('');
  const [gitInit, setGitInit] = useState(false);
  // organization the new project is filed under (0 = local)
  const [ownerId, setOwnerId] = useState<number | null>(null);
  const owner = ownerId ?? activeAccountId;
  // names offered as the license holder: the GitHub user + organizations of the chosen account
  const [holders, setHolders] = useState<string[]>([]);
  useEffect(() => {
    if (!isCreating || owner <= 0) { setHolders([]); return; }
    let live = true;
    void fetchAccountOwners(owner).then((list) => { if (live) setHolders(list); });
    return () => { live = false; };
  }, [isCreating, owner]);
  // compact icon rail (remembered)
  const [rail, setRail] = useState(false);
  useEffect(() => {
    try { setRail(window.localStorage.getItem(RAIL_KEY) === '1'); } catch { /* ignore */ }
  }, []);
  const toggleRail = () =>
    setRail((prev) => {
      try { window.localStorage.setItem(RAIL_KEY, prev ? '0' : '1'); } catch { /* ignore */ }
      return !prev;
    });

  // Restore starred projects
  useEffect(() => {
    setStarred(loadStarred());
  }, []);

  // Close the project row menu on outside click / Escape
  useEffect(() => {
    if (menuFor === null) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuFor(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuFor(null);
      // Command palette hotkey — dismiss the row menu behind it
      if ((e.ctrlKey || e.metaKey) && matchHotkey(e, 'KeyK', 'k', 'л')) setMenuFor(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuFor]);

  const toggleStar = (projectId: number) => {
    setStarred((prev) => {
      const next = prev.includes(projectId)
        ? prev.filter((id) => id !== projectId)
        : [...prev, projectId];
      try {
        window.localStorage.setItem(STARRED_KEY, JSON.stringify(next));
      } catch { /* ignore */ }
      return next;
    });
  };

  // Recent = all projects (backend order); Starred = starred only
  const needle = filter.trim().toLowerCase();
  const filteredProjects = (section === 'starred' ? projects.filter((p) => starred.includes(p.id)) : projects).filter(
    (p) => !needle || p.name.toLowerCase().includes(needle),
  );
  // "momcare · backend" and "momcare" share the group "momcare": a group keeps the place of its
  // first project and folds under a header; projects without a group stay single rows
  const groupOf = (name: string): string => name.split(' · ')[0].trim();
  const groupSize = new Map<string, number>();
  for (const p of filteredProjects) groupSize.set(groupOf(p.name), (groupSize.get(groupOf(p.name)) ?? 0) + 1);
  const isGrouped = (name: string): boolean => name.includes(' · ') || (groupSize.get(groupOf(name)) ?? 0) > 1;
  const slot = (p: { id: number; name: string }): string => (isGrouped(p.name) ? groupOf(p.name) : `#${p.id}`);
  const firstAt = new Map<string, number>();
  filteredProjects.forEach((p, i) => { if (!firstAt.has(slot(p))) firstAt.set(slot(p), i); });
  const visibleProjects = [...filteredProjects].sort((a, b) => {
    const d = (firstAt.get(slot(a)) ?? 0) - (firstAt.get(slot(b)) ?? 0);
    if (d) return d;
    const g = groupOf(a.name);
    if (a.name === g) return -1; // the group's own root project first
    if (b.name === g) return 1;
    return a.name.localeCompare(b.name);
  });
  const [foldedGroups, setFoldedGroups] = useState<string[]>([]);
  useEffect(() => {
    try { setFoldedGroups(JSON.parse(window.localStorage.getItem('otto-folded-groups') ?? '[]') as string[]); } catch { /* ignore */ }
  }, []);
  const toggleGroup = (g: string) => setFoldedGroups((prev) => {
    const folding = !prev.includes(g);
    // folding a group also folds the chat lists of its projects, so it opens again compact
    if (folding) {
      const ids = filteredProjects.filter((p) => isGrouped(p.name) && groupOf(p.name) === g).map((p) => p.id);
      setCollapsed((c) => [...new Set([...c, ...ids])]);
    }
    const next = folding ? [...prev, g] : prev.filter((x) => x !== g);
    try { window.localStorage.setItem('otto-folded-groups', JSON.stringify(next)); } catch { /* ignore */ }
    return next;
  });

  const openCreate = () => {
    try {
      setHolder(window.localStorage.getItem('otto-license-holder') ?? '');
      setGitignore(window.localStorage.getItem('otto-gitignore') ?? 'none');
      setLicense(window.localStorage.getItem('otto-license') ?? 'none');
      setGitInit(window.localStorage.getItem('otto-git-init') === '1');
    } catch { /* ignore */ }
    if (!templates) void fetchTemplates().then(setTemplates).catch(() => undefined);
    setNewProjectName('');
    setLinkedFolder(null);
    setIsBrowsing(false);
    setCreateError(null);
    setIsCreating(true);
  };

  const closeCreate = () => {
    setIsCreating(false);
    setIsBrowsing(false);
    setCreateError(null);
  };

  // Folder browser for binding an existing folder
  const handleCreate = async () => {
    const name = newProjectName.trim();
    if ((!name && !linkedFolder) || creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      try {
        window.localStorage.setItem('otto-license-holder', holder);
        window.localStorage.setItem('otto-gitignore', gitignore);
        window.localStorage.setItem('otto-license', license);
        window.localStorage.setItem('otto-git-init', gitInit ? '1' : '0');
      } catch { /* ignore */ }
      await onCreateProject(name || linkedFolder!.split('/').pop()!, linkedFolder ?? undefined, {
        gitignore,
        license,
        license_holder: holder.trim(),
        git_init: gitInit,
        account_id: owner,
      });
      setOwnerId(null);
      setNewProjectName('');
      setLinkedFolder(null);
      setIsCreating(false);
      setIsBrowsing(false);
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : t('sb.createFailed'));
    } finally {
      setCreating(false);
    }
  };


  return (
    <aside className={`${rail ? 'w-[64px]' : 'w-[260px]'} shrink-0 transition-[width] duration-200 border-r border-[var(--border-color)] bg-[var(--bg-secondary)] flex flex-col overflow-hidden relative`}>
      {rail ? (
        <>
      {/* Compact rail: icons only */}
      <div className="no-scrollbar flex flex-1 flex-col items-center gap-1.5 overflow-y-auto px-2 py-3">
        <button
          onClick={openCreate}
          title={t('sidebar.newProject')}
          aria-label={t('sidebar.newProject')}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)] transition-colors"
        >
          <Plus size={18} strokeWidth={2.5} />
        </button>
        <button
          onClick={() => onViewChange('home')}
          title={t('sidebar.home')}
          aria-label={t('sidebar.home')}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
        >
          <Home size={17} />
        </button>
        <span className="my-1 h-px w-7 shrink-0 bg-[var(--border-color)]" />
        {projects.map((project) => {
          const isSelected = selectedProject?.id === project.id;
          const parts = project.name.split(' · ');
          const short = parts.length > 1 ? (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase() : project.name.trim().slice(0, 2).toUpperCase();
          return (
            <button
              key={project.id}
              onClick={() => { onSelectProject(project); onViewChange('chat'); }}
              title={project.name}
              aria-label={project.name}
              className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[12px] font-semibold tracking-tight transition-colors ${isSelected ? 'bg-[var(--accent-glow)] text-[var(--accent)] shadow-[inset_0_0_0_1px_var(--accent)]' : 'bg-[var(--bg-tertiary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'}`}
            >
              {short || '?'}
              {isSelected && busy && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--accent)] ring-2 ring-[var(--bg-secondary)]" />}
            </button>
          );
        })}
      </div>
      <div className="flex flex-col items-center gap-0.5 border-t border-[var(--border-color)] py-2">
        {([['plugins', t('nav.plugins'), Puzzle], ['connectors', t('nav.connectors'), Cable], ['docs', t('sidebar.docs'), BookOpen], ['settings', t('sidebar.settings'), SettingsIcon]] as const).map(([id, label, Icon]) => (
          <button key={id} onClick={() => onViewChange(id)} title={label} aria-label={label}
            className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${currentView === id ? 'bg-[var(--accent-glow)] text-[var(--accent)]' : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'}`}>
            <Icon size={16} />
          </button>
        ))}
        <button
          onClick={toggleRail}
          title={t('sb.expand')}
          aria-label={t('sb.expand')}
          className="mt-1 flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
        >
          <PanelLeftOpen size={16} />
        </button>
      </div>
        </>
      ) : (
        <>
      {/* Header: create + views */}
      <div className="p-2.5 pb-2 space-y-2">

        <div className="flex items-center gap-1.5">
          <button
            onClick={openCreate}
            className="flex-1 h-8 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] text-[13px] font-semibold hover:bg-[var(--accent-hover)] transition-all flex items-center justify-center gap-1.5 glow"
          >
            <Plus size={15} strokeWidth={2.5} /> {t('sidebar.newProject')}
          </button>
          <button
            onClick={() => onViewChange('home')}
            title={t('sidebar.home')}
            aria-label={t('sidebar.home')}
            className="h-8 w-8 shrink-0 rounded-lg border border-[var(--border-color)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors flex items-center justify-center"
          >
            <Home size={14} />
          </button>
        </div>

        {/* All / Starred */}
        <div className="grid grid-cols-2 gap-0.5 rounded-lg bg-[var(--bg-tertiary)] p-0.5 text-xs">
          {(['recent', 'starred'] as const).map((id) => (
            <button
              key={id}
              onClick={() => setSection(id)}
              className={`flex items-center justify-center gap-1.5 rounded-md py-1 transition-colors ${
                section === id
                  ? 'bg-[var(--bg-secondary)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {id === 'recent' ? <Clock size={12} /> : <Star size={12} />}
              {id === 'recent' ? t('sidebar.recent') : t('sidebar.starred')}
              <span className="tabular-nums opacity-60">{id === 'recent' ? projects.length : starred.filter((sid) => projects.some((p) => p.id === sid)).length}</span>
            </button>
          ))}
        </div>

        {projects.length > 4 && (
          <label className="relative block">
            <Search size={12} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t('sb.filter')}
              className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)]/50 py-1.5 pl-7 pr-2 text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]/60"
            />
          </label>
        )}
      </div>

      {/* Project list */}
      <div className="flex-1 overflow-y-auto px-2 pb-2 border-t border-[var(--border-color)]">
        <div className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-widest px-2 pt-3 pb-1.5">
          {section === 'starred' ? t('sidebar.starred') : t('sidebar.projects')}
        </div>

        {visibleProjects.length === 0 && (
          <div className="text-xs text-[var(--text-muted)] text-center py-6 px-2 whitespace-pre-line">
            {filter.trim() ? t('sb.noMatch') : section === 'starred' ? t('sidebar.noStarred') : t('sidebar.noProjects')}
          </div>
        )}

        {visibleProjects.map((project, index) => {
          const isSelected = selectedProject?.id === project.id;
          const isStarred = starred.includes(project.id);
          const menuOpen = menuFor === project.id;
          const group = isGrouped(project.name) ? groupOf(project.name) : '';
          const prev = visibleProjects[index - 1];
          const startsGroup = !!group && (!prev || !isGrouped(prev.name) || groupOf(prev.name) !== group);
          const folded = !!group && foldedGroups.includes(group) && !needle;
          const header = startsGroup && (
            <button
              onClick={() => toggleGroup(group)}
              className="mt-2 mb-0.5 flex w-full items-center gap-1 px-1.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <ChevronRight size={12} className={`transition-transform ${folded ? '' : 'rotate-90'}`} />
              <span className="truncate">{group}</span>
              {folded && selectedProject && groupOf(selectedProject.name) === group && (
                <span className="ml-1 flex min-w-0 items-center gap-1 rounded-md bg-[var(--accent-glow)] px-1.5 py-0.5 font-medium normal-case tracking-normal text-[var(--accent)]">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                  <span className="truncate">{selectedProject.name.slice(selectedProject.name.indexOf(' · ') + 3)}</span>
                </span>
              )}
              <span className="ml-auto font-normal normal-case">{groupSize.get(group)}</span>
            </button>
          );
          if (folded) return header ? <Fragment key={`g-${group}`}>{header}</Fragment> : null;
          const shown = group && project.name !== group ? project.name.slice(project.name.indexOf(' · ') + 3) : project.name;
          return (
            <Fragment key={project.id}>
            {header}
            <div className={`mb-0.5 ${group ? 'ml-3' : ''}`}>
              <div
                className={`group relative flex h-10 items-center gap-2.5 rounded-xl pl-3 pr-1.5 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[var(--bg-active)] text-[var(--text-primary)] shadow-[inset_0_0_0_1px_var(--border-color)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]'
                }`}
                onClick={() => {
                  if (menuFor !== null) setMenuFor(null);
                  if (isSelected) setCollapsed((c) => (c.includes(project.id) ? c.filter((id) => id !== project.id) : [...c, project.id]));
                  else { setCollapsed((c) => c.filter((id) => id !== project.id)); onSelectProject(project); }
                }}
              >
                <FolderIcon size={15} className={`shrink-0 ${isSelected ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`} aria-hidden="true" />
                <span className="flex min-w-0 flex-1 items-center gap-1" title={project.path}>
                  <span className={`truncate text-[14px] ${isSelected ? 'font-medium' : ''}`}>{shown}</span>
                  {isStarred && <Star size={10} className="shrink-0 text-[var(--accent)]" fill="currentColor" />}
                </span>

                {/* Row actions */}
                <span className="flex shrink-0 items-center">
                  {isSelected && (
                    <ChevronRight
                      size={13}
                      className={`text-[var(--text-muted)] transition-transform ${collapsed.includes(project.id) ? '' : 'rotate-90'} group-hover:hidden`}
                    />
                  )}
                  <button
                    onClick={(e) => { e.stopPropagation(); toggleStar(project.id); }}
                    className={`p-1 rounded ${isStarred ? 'opacity-0 group-hover:opacity-100 text-[var(--accent)]' : 'opacity-0 group-hover:opacity-100 text-[var(--text-muted)] hover:text-[var(--accent)]'}`}
                    title={isStarred ? t('sb.unstar') : t('sb.star')}
                  >
                    <Star size={13} fill={isStarred ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); setMenuFor(menuOpen ? null : project.id); }}
                    className={`p-1 rounded ${menuOpen ? 'block text-[var(--text-primary)]' : 'opacity-0 group-hover:opacity-100 text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
                    title={t('sb.projectMenu')}
                  >
                    <MoreHorizontal size={14} />
                  </button>
                </span>

                {/* Row dropdown */}
                {menuOpen && (
                  <div
                    ref={menuRef}
                    className="absolute right-1 top-full mt-0.5 z-30 w-44 glass rounded-lg border border-[var(--border-color)] py-1 shadow-lg"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => { setMenuFor(null); onSelectProject(project); onViewChange('chat'); }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      <MessageSquare size={13} /> {t('sb.openChat')}
                    </button>
                    <button
                      onClick={() => { setMenuFor(null); onSelectProject(project); onViewChange('project'); }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      <FolderOpen size={13} /> {t('sb.openFiles')}
                    </button>
                    <button
                      onClick={() => { setMenuFor(null); toggleStar(project.id); }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      <Star size={13} /> {isStarred ? t('sb.unstar2') : t('sb.star2')}
                    </button>
                    <button
                      onClick={() => { setMenuFor(null); onEditProject?.(project); }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      <Pencil size={13} /> {t('sb.editProject')}
                    </button>
                    <div className="my-1 border-t border-[var(--border-color)]" />
                    <button
                      onClick={async () => { setMenuFor(null); if (await confirm({ title: t('sb.deleteProject'), message: t('sb.delProjectMsg', { name: project.name }), danger: true, confirmText: t('common.delete') })) onDeleteProject(project.id); }}
                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-[var(--error)] hover:bg-[var(--error)]/10 transition-colors"
                    >
                      <Trash2 size={13} /> {t('sb.deleteProject')}
                    </button>
                  </div>
                )}
              </div>

              {/* Chats under the selected project */}
              {isSelected && !collapsed.includes(project.id) && (
                <div className="mb-1.5 ml-[22px] mt-0.5 space-y-px border-l border-[var(--border-color)] pl-2">
                  {chats.map((chat) => {
                    const activeChat = chat.id === selectedChatId;
                    const running = busy && activeChat;
                    return (
                      <div
                        key={chat.id}
                        className={`group/chat flex h-8 items-center justify-between gap-2 rounded-lg pl-2.5 pr-2 cursor-pointer text-[13px] transition-colors ${
                          activeChat
                            ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                            : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-secondary)]'
                        }`}
                        onClick={() => { if (renamingChat !== chat.id) { onSelectChat?.(chat.id); onViewChange('chat'); } }}
                        title={chat.title}
                      >
                        {renamingChat === chat.id ? (
                          <input
                            autoFocus
                            value={renameValue}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setRenameValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') { if (renameValue.trim()) onRenameChat?.(chat.id, renameValue.trim()); setRenamingChat(null); }
                              if (e.key === 'Escape') setRenamingChat(null);
                            }}
                            onBlur={() => { if (renameValue.trim() && renameValue.trim() !== chat.title) onRenameChat?.(chat.id, renameValue.trim()); setRenamingChat(null); }}
                            className="flex-1 min-w-0 rounded border border-[var(--accent)]/50 bg-[var(--bg-primary)] px-1 py-0.5 text-xs outline-none"
                          />
                        ) : (
                          <span className="flex min-w-0 items-center gap-1.5">
                            {running ? (
                              <Loader2 size={12} className="shrink-0 animate-spin text-[var(--accent)]" />
                            ) : (
                              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${activeChat ? 'bg-[var(--accent)]' : 'bg-transparent'}`} />
                            )}
                            <span className={`truncate ${activeChat ? 'font-medium' : ''}`}>{chat.title}</span>
                          </span>
                        )}
                        <span className="flex shrink-0 items-center gap-1">
                          <span className="text-[11px] tabular-nums text-[var(--text-muted)] group-hover/chat:hidden">
                            {running ? '' : ago(chat.updated_at || chat.created_at, locale)}
                          </span>
                          <span className="hidden items-center gap-0.5 group-hover/chat:flex">
                            <button
                              onClick={(e) => { e.stopPropagation(); setRenameValue(chat.title); setRenamingChat(chat.id); }}
                              className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                              title={t('common.rename')}
                            ><Pencil size={11} /></button>
                            <button
                              onClick={async (e) => {
                                e.stopPropagation();
                                if (await confirm({ title: t('sb.delChatTitle'), message: t('sb.delChatMsg', { name: chat.title }), danger: true, confirmText: t('common.delete') })) onDeleteChat?.(chat.id);
                              }}
                              className="text-[var(--text-muted)] hover:text-[var(--error)]"
                              title={t('sb.delChatTitle')}
                            ><Trash2 size={11} /></button>
                          </span>
                        </span>
                      </div>
                    );
                  })}
                  <button
                    onClick={() => onAddChat?.()}
                    className="flex h-8 w-full items-center gap-1.5 rounded-lg pl-2.5 pr-2 text-[13px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] transition-colors"
                  >
                    <Plus size={12} /> {t('sidebar.newChat')}
                  </button>
                </div>
              )}
            </div>
            </Fragment>
          );
        })}
      </div>

      {/* Footer: collapse toggle (bottom-left) + documentation / settings as icons */}
      <div className="border-t border-[var(--border-color)] p-2">
        <div className="flex items-center gap-1">
          <button
            onClick={toggleRail}
            title={t('sb.collapse')}
            aria-label={t('sb.collapse')}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors"
          >
            <PanelLeftClose size={16} />
          </button>
          <span className="flex-1" />
          {([['plugins', t('nav.plugins'), Puzzle], ['connectors', t('nav.connectors'), Cable], ['docs', t('sidebar.docs'), BookOpen], ['settings', t('sidebar.settings'), SettingsIcon]] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => onViewChange(id)}
              title={label}
              aria-label={label}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${currentView === id ? 'bg-[var(--accent-glow)] text-[var(--accent)]' : 'text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'}`}
            >
              <Icon size={16} />
            </button>
          ))}
        </div>
      </div>

        </>
      )}

      {/* Create modal */}
      {isCreating && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 animate-fade-in">
          <div className="glass rounded-xl p-5 w-80 animate-fade-in glow">
            <h3 className="text-sm font-semibold mb-3 text-[var(--text-primary)]">{t('sb.createTitle')}</h3>

            {!isBrowsing ? (
              <>
                <input
                  type="text"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
                  placeholder={t('sb.projectName')}
                  className="w-full px-3 py-2.5 rounded-lg bg-[var(--bg-tertiary)] border border-[var(--border-color)] text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] transition-colors"
                  autoFocus
                />

                {/* Folder binding */}
                <div className="mt-3">
                  {linkedFolder ? (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--accent-glow)] border border-[var(--accent)]/30 text-xs">
                      <Link2 size={13} className="text-[var(--accent)] shrink-0" />
                      <span className="truncate text-[var(--text-primary)]" title={linkedFolder}>
                        {linkedFolder}
                      </span>
                      <button
                        onClick={() => setLinkedFolder(null)}
                        className="ml-auto text-[var(--text-muted)] hover:text-[var(--error)] shrink-0"
                        title={t('sb.unlink')}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setIsBrowsing(true)}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-[var(--border-color)] text-xs text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
                    >
                      <Folder size={13} />
                      {t('sb.bind')}
                      <ChevronRight size={13} className="ml-auto" />
                    </button>
                  )}
                  <div className="mt-1.5 text-[10px] text-[var(--text-muted)]">
                    {linkedFolder
                      ? t('sb.usesFolder')
                      : t('sb.newFolder')}
                  </div>
                </div>

                <datalist id="otto-holders">
                  {holders.map((h) => <option key={h} value={h} />)}
                </datalist>
                {/* Organization */}
                <label className="mt-3 block text-xs text-[var(--text-secondary)]">
                  {t('sb.org')}
                  <select
                    value={owner}
                    onChange={(e) => setOwnerId(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-tertiary)] px-2 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                  >
                    <option value={0}>{t('sb.orgLocal')}</option>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.display_name || a.username}</option>)}
                  </select>
                </label>

                {/* Starter files */}
                <div className="mt-3 space-y-2 border-t border-[var(--border-color)] pt-3">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">{t('sb.starter')}</div>
                  <label className="block text-xs text-[var(--text-secondary)]">
                    {t('sb.gitignore')}
                    <select
                      value={gitignore}
                      onChange={(e) => setGitignore(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-tertiary)] px-2 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                    >
                      <option value="none">{t('sb.none')}</option>
                      {templates?.gitignore.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs text-[var(--text-secondary)]">
                    {t('sb.license')}
                    <select
                      value={license}
                      onChange={(e) => setLicense(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-tertiary)] px-2 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                    >
                      <option value="none">{t('sb.none')}</option>
                      {templates?.licenses.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                    </select>
                  </label>
                  {templates?.licenses.find((l) => l.id === license)?.holder && (
                    <input
                      list="otto-holders"
                      value={holder}
                      onChange={(e) => setHolder(e.target.value)}
                      placeholder={t('sb.holder')}
                      aria-label={t('sb.holder')}
                      className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-tertiary)] px-2 py-1.5 text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)] focus:border-[var(--accent)]"
                    />
                  )}
                  <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <input type="checkbox" checked={gitInit} onChange={(e) => setGitInit(e.target.checked)} />
                    {t('sb.gitInit')}
                  </label>
                </div>

                {createError && (
                  <div className="mt-2 text-xs text-[var(--error)]">{createError}</div>
                )}

                <div className="flex gap-2 mt-4">
                  <button
                    onClick={handleCreate}
                    disabled={creating || (!newProjectName.trim() && !linkedFolder)}
                    className="flex-1 px-3 py-2 rounded-lg bg-[var(--accent)] text-[var(--on-accent)] text-sm font-semibold hover:bg-[var(--accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-1.5"
                  >
                    {creating ? (
                      <span className="w-3.5 h-3.5 border-2 border-[var(--on-accent)] border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <FilePlus2 size={14} />
                    )}
                    {t('common.create')}
                  </button>
                  <button
                    onClick={closeCreate}
                    className="flex-1 px-3 py-2 rounded-lg bg-[var(--bg-tertiary)] text-[var(--text-secondary)] text-sm hover:bg-[var(--bg-hover)] transition-colors"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </>
            ) : (
              /* Folder browser: any folder on disk */
              <FolderBrowser
                onSelect={(path) => {
                  setLinkedFolder(path);
                  setIsBrowsing(false);
                }}
                onCancel={() => setIsBrowsing(false)}
              />
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
