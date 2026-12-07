/**
 * Sync of local Claude Code sessions (`~/.claude/projects/<folder>/<session>.jsonl`)
 * into otto: each session becomes a chat of the otto project bound to the same
 * folder (`cwd`). Folders without a project get one, if the folder still exists.
 * Only the conversation text is taken (your prompts and Claude's replies),
 * not tool calls. Files that did not change since the last sync are skipped;
 * messages keep their Claude ids, so a re-sync never duplicates them.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { Db } from './db';

export interface ClaudeSyncResult {
  sessions: number;
  projects: number;
  messages: number;
}

interface SessionMessage { id: string; role: 'user' | 'assistant'; text: string; time: number }
export interface ParsedSession { id: string; cwd: string; title: string; messages: SessionMessage[]; headless?: boolean }

type Obj = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Text blocks of a message's content (string or block list); tool calls/results are left out. */
function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return (content as Obj[]).filter((b) => b && b.type === 'text').map((b) => str(b.text)).join('\n\n');
}

/** Prompts that are Claude Code plumbing, not something the user typed. */
const NOISE = /^\s*(<command-|<local-command|<system-reminder|<task-notification|<wake |<relay |<project_claude_message|Caveat: The messages below)/;

/** Longer lines are request dumps and file snapshots, never conversation text worth keeping. */
const MAX_LINE = 4 * 1024 * 1024;

/** Lines of a file, read in chunks (session files can be larger than a JS string may be). */
export async function* fileLines(file: string): AsyncGenerator<string> {
  const fh = await fs.promises.open(file, 'r');
  try {
    const chunk = Buffer.alloc(1024 * 1024);
    let parts: Buffer[] = [];
    let size = 0;
    let skipping = false;
    for (;;) {
      const { bytesRead: n } = await fh.read(chunk, 0, chunk.length, null);
      if (n <= 0) break;
      let start = 0;
      for (;;) {
        const nl = chunk.indexOf(10, start);
        const end = nl < 0 || nl >= n ? n : nl;
        if (!skipping) {
          if (size + end - start > MAX_LINE) { skipping = true; parts = []; size = 0; }
          else { parts.push(Buffer.from(chunk.subarray(start, end))); size += end - start; }
        }
        if (nl < 0 || nl >= n) break;
        if (!skipping && size) yield Buffer.concat(parts).toString('utf8');
        parts = []; size = 0; skipping = false;
        start = nl + 1;
      }
    }
    if (!skipping && size) yield Buffer.concat(parts).toString('utf8');
  } finally {
    await fh.close();
  }
}

/** Lines worth parsing: conversation turns and titles. */
const WANTED = /"type":"(user|assistant|custom-title|summary)"/;

export async function parseSession(lines: Iterable<string> | AsyncIterable<string>, fallbackId: string): Promise<ParsedSession> {
  const session: ParsedSession = { id: fallbackId, cwd: '', title: '', messages: [] };
  for await (const line of lines) {
    if (!line.trim() || !WANTED.test(line)) continue;
    let x: Obj;
    try { x = JSON.parse(line) as Obj; } catch { continue; }
    if (x.sessionId) session.id = str(x.sessionId) || session.id;
    if (x.type === 'custom-title' && str(x.customTitle)) session.title = str(x.customTitle);
    if (x.type === 'summary' && str(x.summary) && !session.title) session.title = str(x.summary);
    if ((x.type !== 'user' && x.type !== 'assistant') || x.isMeta || x.isSidechain) continue;
    if (!session.cwd && str(x.cwd)) session.cwd = str(x.cwd);
    // `claude -p` runs (otto's own CLI turns) already live in otto's chats
    if (x.entrypoint === 'sdk-cli') session.headless = true;
    const message = (x.message ?? {}) as Obj;
    const text = textOf(message.content).trim();
    if (!text || (x.type === 'user' && NOISE.test(text))) continue;
    const time = Date.parse(str(x.timestamp)) || Date.now();
    const last = session.messages[session.messages.length - 1];
    // one assistant reply is written as several lines sharing message.id
    const replyId = x.type === 'assistant' && str(message.id) ? `cc-${str(message.id)}` : '';
    if (replyId && last && last.id === replyId) { last.text += `\n\n${text}`; continue; }
    session.messages.push({ id: replyId || `cc-${str(x.uuid) || `${session.id}-${session.messages.length}`}`, role: x.type, text, time });
  }
  if (!session.title) {
    const first = session.messages.find((m) => m.role === 'user' && !m.text.trimStart().startsWith('<'))?.text ?? 'Claude Code';
    session.title = first.replace(/\s+/g, ' ').slice(0, 60);
  }
  return session;
}

const sameDir = (a: string, b: string): boolean =>
  process.platform === 'win32' ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b);

let running: Promise<ClaudeSyncResult> | null = null;

/** One sync at a time: a call during a running sync gets that sync's result. */
export function syncClaudeSessions(db: Db, accountId = 0, root = path.join(os.homedir(), '.claude', 'projects')): Promise<ClaudeSyncResult> {
  running ??= runSync(db, accountId, root).finally(() => { running = null; });
  return running;
}

async function runSync(db: Db, accountId: number, root: string): Promise<ClaudeSyncResult> {
  const result: ClaudeSyncResult = { sessions: 0, projects: 0, messages: 0 };
  if (!fs.existsSync(root)) return result;
  const projects = db.listProjects(accountId);
  // v2: one full pass to drop chats imported from otto's own headless runs
  const recheck = db.getSetting('claude-sync:v2') !== '1';

  for (const dir of fs.readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const folder = path.join(root, dir.name);
    for (const file of fs.readdirSync(folder)) {
      if (!file.endsWith('.jsonl')) continue;
      const full = path.join(folder, file);
      const stat = fs.statSync(full);
      const stamp = `${stat.size}:${Math.trunc(stat.mtimeMs)}`;
      const key = `claude-sync:${dir.name}/${file}`;
      const [seenStamp, seenChat] = db.getSetting(key).split('|');
      if (!recheck && seenStamp === stamp && seenChat && db.getChat(Number(seenChat))) continue;

      const s = await parseSession(fileLines(full), file.replace(/\.jsonl$/, ''));
      if (s.headless) {
        // drop the imported copy, unless the user went on chatting in it
        const id = Number(seenChat);
        if (seenChat && db.getChat(id) && db.getMessages(id, 100000).every((m) => String(m.id).startsWith('cc-'))) db.deleteChat(id);
        db.setSetting(key, `${stamp}|`);
        continue;
      }
      if (!s.messages.length || !s.cwd) { db.setSetting(key, `${stamp}|`); continue; }
      // a Claude Code worktree (<repo>/.claude/worktrees/<name>) belongs to its repository's project
      s.cwd = s.cwd.replace(/[\\/]\.claude[\\/]worktrees[\\/][^\\/]+.*$/, '');

      let project = projects.find((p) => sameDir(p.path, s.cwd));
      if (!project) {
        const existing = db.findProjectByPath(path.resolve(s.cwd));
        if (existing !== null) project = db.getProject(existing) ?? undefined;
      }
      if (!project) {
        // a deleted folder or a throwaway temp folder: nothing to bind to
        if (!fs.existsSync(s.cwd) || sameDir(path.dirname(s.cwd), os.tmpdir()) || s.cwd.startsWith(os.tmpdir())) {
          db.setSetting(key, `${stamp}|`);
          continue;
        }
        const id = db.createProject(path.basename(s.cwd) || s.cwd, path.resolve(s.cwd), accountId);
        project = db.getProject(id)!;
        projects.push(project);
        result.projects++;
      }

      let chat = seenChat ? db.getChat(Number(seenChat)) : null;
      if (!chat || chat.project_id !== project.id) chat = db.createChat(project.id, s.title);
      else if (chat.title !== s.title) db.renameChat(chat.id, s.title);
      const before = new Set(db.getMessages(chat.id, 100000).map((m) => m.id));
      // new messages only, in batches, giving the server a breath between them
      const fresh = s.messages.filter((m) => !before.has(m.id));
      for (let i = 0; i < fresh.length; i += 200) {
        const batch = fresh.slice(i, i + 200);
        db.transaction(() => {
          for (const m of batch) db.saveMessage(m.id, project!.id, chat!.id, m.role, m.text, null, false, m.time);
        });
        result.messages += batch.length;
        await new Promise((r) => setImmediate(r));
      }
      db.setSetting(key, `${stamp}|${chat.id}`);
      result.sessions++;
    }
  }
  db.setSetting('claude-sync:v2', '1');
  return result;
}
