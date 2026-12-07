import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Db } from '../db';
import { configureMemory, forget, projectContext, projectMemoryFile, readFacts, remember, runMemoryTool } from '../memory';
import { cronMatches, listSchedules, nextRun, parseCron, saveSchedule } from '../schedule';
import { afterEditNote, runHooks } from '../hooks';
import { runTool } from '../workspacetools';

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));

test('memory: remember keeps facts once, forget removes them, both reach the prompt with OTTO.md', () => {
  const root = tmp('otto-mem-');
  const data = tmp('otto-mem-data-');
  configureMemory({ dataDir: data });
  try {
    const file = projectMemoryFile(root);
    remember(file, 'Uses pnpm');
    remember(file, 'uses PNPM');
    assert.deepEqual(readFacts(file), ['uses PNPM']);
    assert.equal(runMemoryTool(root, 'remember', { fact: 'Answer in Russian', scope: 'global' }), 'Remembered: Answer in Russian');
    fs.writeFileSync(path.join(root, 'OTTO.md'), 'Never touch /legacy');
    fs.writeFileSync(path.join(root, 'CLAUDE.md'), 'claude-only rule');
    const ctx = projectContext(root);
    assert.match(ctx, /Never touch \/legacy/);
    assert.doesNotMatch(ctx, /claude-only rule/);
    assert.match(ctx, /- Answer in Russian\n- uses PNPM/);
    assert.equal(forget(file, 'pnpm'), 'Forgot 1 fact(s)');
    assert.deepEqual(readFacts(file), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(data, { recursive: true, force: true });
  }
});

test('cron: fields, ranges, steps, and the day-of-month / day-of-week OR rule', () => {
  assert.equal(parseCron('* * *'), null);
  assert.equal(parseCron('61 * * * *'), null);
  const mon9 = new Date(2026, 11, 7, 9, 0); // Monday 7 Dec 2026, 09:00
  assert.ok(cronMatches('0 9 * * 1-5', mon9));
  assert.ok(!cronMatches('0 9 * * 6,0', mon9));
  assert.ok(cronMatches('*/15 * * * *', new Date(2026, 0, 1, 3, 45)));
  assert.ok(cronMatches('0 9 1 * 1', mon9)); // Monday matches even though it is not the 1st
  assert.ok(cronMatches('0 0 * * 7', new Date(2026, 11, 6, 0, 0))); // 7 = Sunday
  assert.equal(nextRun('0 9 * * *', new Date(2026, 11, 7, 9, 0)), new Date(2026, 11, 8, 9, 0).getTime());
});

test('schedules are validated and stored', () => {
  const dir = tmp('otto-sch-');
  const db = new Db(path.join(dir, 'a.db'));
  try {
    const pid = db.createProject('p', dir);
    assert.throws(() => saveSchedule(db, { projectId: pid, prompt: 'x', cron: 'nope' }), /Invalid schedule/);
    const s = saveSchedule(db, { projectId: pid, prompt: 'Run the tests', cron: '0 9 * * 1-5' });
    assert.equal(s.title, 'Run the tests');
    saveSchedule(db, { ...s, enabled: false });
    assert.deepEqual(listSchedules(db).map((x) => [x.id, x.enabled]), [[s.id, false]]);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('hooks: afterEdit failures go back to the agent with the write result', () => {
  const root = tmp('otto-hook-');
  try {
    fs.mkdirSync(path.join(root, '.otto'));
    fs.writeFileSync(path.join(root, 'check.js'), "const t = require('fs').readFileSync(process.argv[2], 'utf8'); if (t.includes('BAD')) { console.log('lint: BAD found'); process.exit(1); }");
    fs.writeFileSync(path.join(root, '.otto', 'hooks.json'), JSON.stringify({ afterEdit: ['node check.js {file}'], afterRun: ['node -e "console.log(42)"'] }));
    assert.deepEqual(runHooks(root, 'afterRun').map((h) => [h.ok, h.output]), [[true, '42']]);
    assert.match(afterEditNote(root, 'missing.txt'), /^\n\nHOOK FAILED/);
    const ok = runTool(root, 'write_file', { path: 'a.txt', content: 'fine' });
    assert.doesNotMatch(ok, /HOOK FAILED/);
    const bad = runTool(root, 'write_file', { path: 'b.txt', content: 'BAD' });
    assert.match(bad, /HOOK FAILED[\s\S]*lint: BAD found/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
