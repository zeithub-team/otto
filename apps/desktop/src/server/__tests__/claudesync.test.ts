import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Db } from '../db';
import { parseSession, syncClaudeSessions } from '../claudesync';

const line = (o: object) => JSON.stringify(o);

function sessionLines(cwd: string): string[] {
  return [
    line({ type: 'queue-operation', sessionId: 's1' }),
    line({ type: 'user', uuid: 'u1', sessionId: 's1', cwd, timestamp: '2026-12-01T10:00:00Z', message: { role: 'user', content: 'Build the page' } }),
    line({ type: 'user', uuid: 'u0', isMeta: true, cwd, message: { role: 'user', content: 'meta' } }),
    line({ type: 'assistant', uuid: 'a1', cwd, timestamp: '2026-12-01T10:00:02Z', message: { id: 'msg_1', role: 'assistant', content: [{ type: 'thinking', thinking: 'x' }] } }),
    line({ type: 'assistant', uuid: 'a2', cwd, timestamp: '2026-12-01T10:00:03Z', message: { id: 'msg_1', role: 'assistant', content: [{ type: 'text', text: 'Reading files.' }] } }),
    line({ type: 'assistant', uuid: 'a3', cwd, message: { id: 'msg_1', role: 'assistant', content: [{ type: 'tool_use', name: 'Read' }] } }),
    line({ type: 'user', uuid: 'u2', cwd, message: { role: 'user', content: [{ type: 'tool_result', content: 'file body' }] } }),
    line({ type: 'assistant', uuid: 'a4', cwd, message: { id: 'msg_1', role: 'assistant', content: [{ type: 'text', text: 'Done.' }] } }),
    line({ type: 'user', uuid: 'u3', cwd, message: { role: 'user', content: '<command-name>/clear</command-name>' } }),
    line({ type: 'custom-title', customTitle: 'Landing page', sessionId: 's1' }),
  ];
}

test('a session keeps only prompts and reply text; one reply split over lines is merged', async () => {
  const s = await parseSession(sessionLines('/p'), 'file');
  assert.equal(s.id, 's1');
  assert.equal(s.cwd, '/p');
  assert.equal(s.title, 'Landing page');
  assert.deepEqual(s.messages.map((m) => [m.role, m.text]), [['user', 'Build the page'], ['assistant', 'Reading files.\n\nDone.']]);
});

test('sync creates the project for the folder, adds only new messages, skips gone folders', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'otto-claude-sync-'));
  const db = new Db(path.join(root, 'app.db'));
  try {
    const work = path.join(os.homedir(), `.otto-sync-test-${process.pid}`);
    fs.mkdirSync(work, { recursive: true });
    const sessions = path.join(root, 'projects');
    fs.mkdirSync(path.join(sessions, 'a'), { recursive: true });
    const file = path.join(sessions, 'a', 's1.jsonl');
    fs.writeFileSync(file, sessionLines(work).join('\n'));
    fs.writeFileSync(path.join(sessions, 'a', 'gone.jsonl'), sessionLines(path.join(root, 'no-such-dir')).join('\n'));

    try {
      assert.deepEqual(await syncClaudeSessions(db, 0, sessions), { sessions: 1, projects: 1, messages: 2 });
      assert.deepEqual(await syncClaudeSessions(db, 0, sessions), { sessions: 0, projects: 0, messages: 0 });

      fs.appendFileSync(file, '\n' + line({ type: 'user', uuid: 'u9', cwd: work, message: { role: 'user', content: 'More' } }));
      assert.deepEqual(await syncClaudeSessions(db, 0, sessions), { sessions: 1, projects: 0, messages: 1 });

      const project = db.listProjects().find((p) => p.path === path.resolve(work))!;
      const [chat] = db.listChats(project.id);
      assert.equal(chat.title, 'Landing page');
      assert.deepEqual(db.getMessages(chat.id).map((m) => m.content), ['Build the page', 'Reading files.\n\nDone.', 'More']);
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  } finally {
    db.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
