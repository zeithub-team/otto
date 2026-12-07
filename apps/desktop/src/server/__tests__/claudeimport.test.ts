import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import { Db } from '../db';
import { importClaudeExport, unzip } from '../claudeimport';

/** Minimal zip writer (deflated entries) for the tests. */
function zip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = zlib.deflateRawSync(Buffer.from(text, 'utf8'));
    const nameBuf = Buffer.from(name, 'utf8');
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(Buffer.byteLength(text), 22); lh.writeUInt16LE(nameBuf.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(Buffer.byteLength(text), 24); ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, nameBuf, data);
    central.push(ch, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const projects = [{ uuid: 'p1', name: 'My site', prompt_template: 'Answer in Russian', docs: [{ filename: 'spec.md', content: '# Spec' }] }];
const conversations = [
  {
    uuid: 'c1', name: 'Landing page', project_uuid: 'p1',
    chat_messages: [
      { uuid: 'm1', sender: 'human', created_at: '2026-01-02T10:00:00Z', content: [{ type: 'text', text: 'Make a landing' }], attachments: [{ file_name: 'brief.txt', extracted_content: 'Blue theme' }] },
      { uuid: 'm2', sender: 'assistant', created_at: '2026-01-02T10:00:05Z', text: 'Here it is' },
    ],
  },
  { uuid: 'c2', name: 'Loose chat', chat_messages: [{ uuid: 'm3', sender: 'human', text: 'hi' }] },
  { uuid: 'c3', name: 'Empty', chat_messages: [] },
];

test('unzip reads deflated entries', () => {
  const files = unzip(zip({ 'a.txt': 'hello', 'dir/b.json': '[1]' }));
  assert.equal(files.get('a.txt')!.toString(), 'hello');
  assert.equal(files.get('dir/b.json')!.toString(), '[1]');
});

test('a claude.ai export becomes projects, chats and messages; a second import adds nothing', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'otto-claude-import-'));
  const db = new Db(path.join(root, 'app.db'));
  try {
    const buf = zip({ 'conversations.json': JSON.stringify(conversations), 'projects.json': JSON.stringify(projects) });
    const first = importClaudeExport(db, path.join(root, 'ws'), buf);
    assert.deepEqual(first, { projects: 2, chats: 2, messages: 3, skipped: 0 });

    const list = db.listProjects();
    const site = list.find((p) => p.name === 'My site')!;
    assert.ok(fs.readFileSync(path.join(site.path, 'OTTO.md'), 'utf8').includes('Answer in Russian'));
    assert.equal(fs.readFileSync(path.join(site.path, 'docs', 'spec.md'), 'utf8'), '# Spec');
    const chat = db.listChats(site.id)[0];
    assert.equal(chat.title, 'Landing page');
    const msgs = db.getMessages(chat.id);
    assert.deepEqual(msgs.map((m) => m.role), ['user', 'assistant']);
    assert.ok(msgs[0].content.includes('Make a landing') && msgs[0].content.includes('Blue theme'));
    assert.equal(msgs[0].timestamp, Date.parse('2026-01-02T10:00:00Z'));
    assert.ok(list.some((p) => p.name === 'Claude.ai'));

    const second = importClaudeExport(db, path.join(root, 'ws'), buf);
    assert.deepEqual(second, { projects: 0, chats: 0, messages: 0, skipped: 2 });
  } finally {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a bare conversations.json is accepted too', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'otto-claude-import-'));
  const db = new Db(path.join(root, 'app.db'));
  try {
    const r = importClaudeExport(db, path.join(root, 'ws'), Buffer.from(JSON.stringify(conversations)));
    assert.equal(r.chats, 2);
    assert.throws(() => importClaudeExport(db, root, Buffer.from('{"x":1}')), /Expected/);
  } finally {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
