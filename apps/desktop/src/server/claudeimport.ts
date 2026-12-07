/**
 * Import of a claude.ai data export (Settings → Privacy → Export data).
 *
 * The export is a zip with `conversations.json` and `projects.json`.
 * - every claude.ai project becomes an otto project in `<workspace>/Claude/<name>`;
 *   its instructions go to `OTTO.md` and its knowledge files to `docs/`
 *   (existing files are never overwritten);
 * - every conversation becomes a chat; conversations without a project go to
 *   the project `Claude.ai` (`<workspace>/Claude/Chats`).
 * A second import of the same export adds only what is new.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import type { Db } from './db';

export interface ClaudeImportResult {
  projects: number;
  chats: number;
  messages: number;
  skipped: number;
}

/** Files of a zip archive by name (stored and deflated entries). */
export function unzip(buf: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Not a zip archive');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Damaged zip archive');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    if (method === 0) files.set(name, raw);
    else if (method === 8) files.set(name, zlib.inflateRawSync(raw));
  }
  return files;
}

/** `conversations.json` / `projects.json` from a zip or a bare conversations.json. */
export function readExport(buf: Buffer): { conversations: unknown[]; projects: unknown[] } {
  const isZip = buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50;
  if (!isZip) {
    const data = JSON.parse(buf.toString('utf8'));
    if (!Array.isArray(data)) throw new Error('Expected conversations.json or the export zip');
    return { conversations: data, projects: [] };
  }
  const files = unzip(buf);
  const pick = (base: string): unknown[] => {
    const key = [...files.keys()].find((k) => path.posix.basename(k) === base);
    if (!key) return [];
    const data = JSON.parse(files.get(key)!.toString('utf8'));
    return Array.isArray(data) ? data : [];
  };
  const conversations = pick('conversations.json');
  if (!conversations.length && !files.size) throw new Error('The archive is empty');
  return { conversations, projects: pick('projects.json') };
}

type Obj = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const time = (v: unknown): number => { const t = Date.parse(str(v)); return Number.isFinite(t) ? t : Date.now(); };

/** Safe folder / file name. */
function safeName(name: string, fallback: string): string {
  const clean = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').trim().slice(0, 80);
  return clean || fallback;
}

/** Text of one claude.ai message: its text blocks plus the text of attached files. */
export function messageText(m: Obj): string {
  const blocks = Array.isArray(m.content) ? (m.content as Obj[]) : [];
  const parts = blocks.filter((b) => b && b.type === 'text' && str(b.text)).map((b) => str(b.text));
  let text = parts.length ? parts.join('\n\n') : str(m.text);
  for (const a of (Array.isArray(m.attachments) ? m.attachments : []) as Obj[]) {
    const body = str(a.extracted_content);
    if (body) text += `\n\n**${str(a.file_name) || 'attachment'}**\n\`\`\`\n${body}\n\`\`\``;
  }
  return text.trim();
}

function ensureProject(db: Db, root: string, folder: string, name: string, accountId: number): { id: number; created: boolean; dir: string } {
  const dir = path.resolve(root, 'Claude', folder);
  fs.mkdirSync(dir, { recursive: true });
  const existing = db.findProjectByPath(dir);
  if (existing !== null) return { id: existing, created: false, dir };
  return { id: db.createProject(name, dir, accountId), created: true, dir };
}

function writeOnce(file: string, content: string): void {
  if (!content || fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

export function importClaudeExport(db: Db, workspaceRoot: string, buf: Buffer, accountId = 0): ClaudeImportResult {
  const { conversations, projects } = readExport(buf);
  const result: ClaudeImportResult = { projects: 0, chats: 0, messages: 0, skipped: 0 };
  const projectIds = new Map<string, number>();

  for (const raw of projects as Obj[]) {
    const uuid = str(raw.uuid);
    const name = str(raw.name).trim() || 'Claude project';
    const p = ensureProject(db, workspaceRoot, safeName(name, uuid || 'project'), name, accountId);
    if (p.created) result.projects++;
    if (uuid) projectIds.set(uuid, p.id);
    const instructions = [str(raw.description).trim(), str(raw.prompt_template).trim()].filter(Boolean).join('\n\n');
    writeOnce(path.join(p.dir, 'OTTO.md'), instructions ? `# ${name}\n\n${instructions}\n` : '');
    for (const doc of (Array.isArray(raw.docs) ? raw.docs : []) as Obj[]) {
      writeOnce(path.join(p.dir, 'docs', safeName(str(doc.filename), `${str(doc.uuid) || 'doc'}.md`)), str(doc.content));
    }
  }

  let loose: number | null = null;
  for (const raw of conversations as Obj[]) {
    const uuid = str(raw.uuid);
    const messages = (Array.isArray(raw.chat_messages) ? raw.chat_messages : []) as Obj[];
    if (!messages.length) continue;
    const key = `claude-import:${uuid}`;
    const known = uuid ? Number(db.getSetting(key)) : 0;
    if (known && db.getChat(known)) { result.skipped++; continue; }

    const projectUuid = str(raw.project_uuid) || str((raw.project as Obj | undefined)?.uuid);
    let projectId = projectUuid ? projectIds.get(projectUuid) : undefined;
    if (projectId === undefined) {
      if (loose === null) {
        const p = ensureProject(db, workspaceRoot, 'Chats', 'Claude.ai', accountId);
        if (p.created) result.projects++;
        loose = p.id;
      }
      projectId = loose;
    }

    const chat = db.createChat(projectId, (str(raw.name).trim() || 'Claude chat').slice(0, 200));
    for (const m of messages) {
      const text = messageText(m);
      if (!text) continue;
      const role = str(m.sender) === 'human' ? 'user' : 'assistant';
      db.saveMessage(str(m.uuid) || `claude-${chat.id}-${result.messages}`, projectId, chat.id, role, text, null, false, time(m.created_at));
      result.messages++;
    }
    if (uuid) db.setSetting(key, String(chat.id));
    result.chats++;
  }
  return result;
}
