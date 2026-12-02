import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  antigravityReadable,
  antigravitySteps,
  readAntigravity,
  summaryTime,
  userRequest,
  workspacePath,
} from '../server/adapters/antigravity.js';
import {
  antigravityNativeId,
  antigravityReadOnly,
  antigravitySurface,
} from '../src/shared/antigravity.js';

const FIXTURES = path.join(import.meta.dirname, 'fixtures', 'antigravity');
const C1 = '1b6a3f0e-2d4c-4e8a-9b1f-7c2d3e4f5a61';
const C2 = '2c7b4a1f-3e5d-4f9b-8c2a-8d3e4f5a6b72';
const S1 = '5fae7d4c-6b8a-4c2e-9f5d-b06b7c8d9ea5';
const A1 = '3d8c5b2a-4f6e-4a0c-9d3b-9e4f5a6b7c83';
const A2 = '4e9d6c3b-5a7f-4b1d-8e4c-af5a6b7c8d94';
const I1 = '6abf8e5d-7c9b-4d3f-8a6e-c17c8d9eafb6';
const now = Date.parse('2026-11-30T11:00:30Z');

/** A `~/.gemini` with the fixture homes and their conversation list DBs. */
async function home() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'office-antigravity-'));
  const gemini = path.join(dir, '.gemini');
  await cp(path.join(FIXTURES, 'cli'), path.join(gemini, 'antigravity-cli'), { recursive: true });
  await cp(path.join(FIXTURES, 'app'), path.join(gemini, 'antigravity'), { recursive: true });
  const cli = new DatabaseSync(path.join(gemini, 'antigravity-cli', 'conversation_summaries.db'));
  cli.exec(
    'CREATE TABLE conversation_summaries(conversation_id TEXT PRIMARY KEY, title TEXT, preview TEXT, workspace_uris TEXT, last_modified_time TEXT, step_count INTEGER, nesting_depth INTEGER, agent_name TEXT, parent_conversation_id TEXT, status TEXT, not_fully_idle INTEGER, killed INTEGER)',
  );
  const row = cli.prepare('INSERT INTO conversation_summaries VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  row.run(
    C1,
    'API health check',
    null,
    '["file:///work/api"]',
    '2026-11-30 10:01:00',
    5,
    0,
    null,
    null,
    'CASCADE_RUN_STATUS_IDLE',
    0,
    0,
  );
  row.run(
    C2,
    null,
    '<USER_REQUEST>\nRun the test suite\n</USER_REQUEST>',
    '["file://nas/share", null, "file:///work/web"]',
    '2026-11-30T11:00:04Z',
    3,
    0,
    null,
    null,
    'CASCADE_RUN_STATUS_RUNNING',
    1,
    0,
  );
  row.run(
    S1,
    'Route finder',
    null,
    '["file:///work/api"]',
    '2026-11-30 10:00:20',
    2,
    1,
    'explorer',
    C1,
    'CASCADE_RUN_STATUS_IDLE',
    0,
    0,
  );
  row.run('../../etc', 'not an id', null, null, null, 0, 0, null, null, null, 0, 0);
  cli.close();
  // An IDE list from an older build: most columns missing, no brain folder at all.
  await mkdir(path.join(gemini, 'antigravity-ide'), { recursive: true });
  const ide = new DatabaseSync(path.join(gemini, 'antigravity-ide', 'conversation_summaries.db'));
  ide.exec('CREATE TABLE conversation_summaries(conversation_id TEXT PRIMARY KEY, title TEXT)');
  ide.prepare('INSERT INTO conversation_summaries VALUES (?,?)').run(I1, 'IDE refactor');
  ide.close();
  return { dir, gemini };
}

test('Antigravity ids carry their surface; only agy conversations are writable', () => {
  assert.equal(antigravityNativeId('cli', C1), C1);
  assert.equal(antigravityNativeId('app', A1), `app-${A1}`);
  assert.equal(antigravityNativeId('ide', I1), `ide-${I1}`);
  assert.equal(antigravitySurface(C1), 'cli');
  assert.equal(antigravitySurface(`app-${A1}`), 'app');
  assert.equal(antigravitySurface(`ide-${I1}`), 'ide');
  assert.equal(antigravityReadOnly(C1), false);
  assert.equal(antigravityReadOnly(`app-${A1}`), true);
});

test('Only the conversation list, transcripts and artifact sidecars are ever readable', () => {
  assert.ok(antigravityReadable('conversation_summaries.db'));
  assert.ok(antigravityReadable(`brain/${C1}/.system_generated/logs/transcript.jsonl`));
  assert.ok(antigravityReadable(`brain/${C1}/task.md.metadata.json`));
  for (const secret of [
    '../oauth_creds.json',
    'oauth_creds.json',
    'google_accounts.json',
    'installation_id',
    'user_id',
    'settings.json',
    'mcp_config.json',
    'state.vscdb',
    `conversations/${A2}.pb`,
    `conversations/${C1}.db`,
    `implicit/${C1}.pb`,
    'antigravity-browser-profile/Cookies',
    `browser_recordings/${C1}/frame.png`,
    `brain/${C1}/.system_generated/logs/transcript_full.jsonl`,
    `brain/${C1}/../../oauth_creds.json`,
    `brain/../${C1}/task.md.metadata.json`,
  ])
    assert.equal(antigravityReadable(secret), false, secret);
});

test('Conversation list values: times, folders and wrapped requests', () => {
  assert.equal(summaryTime('2026-11-30 10:01:00'), Date.parse('2026-11-30T10:01:00Z'));
  assert.equal(summaryTime('2026-11-30 10:01:00.250'), Date.parse('2026-11-30T10:01:00.250Z'));
  assert.equal(summaryTime('2026-11-30T10:01:00+09:00'), Date.parse('2026-11-30T01:01:00Z'));
  assert.equal(summaryTime('1793804930000000000'), 1793804930000);
  assert.equal(summaryTime('1793804930000'), 1793804930000);
  assert.equal(summaryTime(1793804930), 1793804930000);
  assert.equal(summaryTime('yesterday'), null);
  assert.equal(summaryTime(null), null);
  assert.equal(workspacePath('["file:///work/api"]'), '/work/api');
  assert.equal(workspacePath('["file:///work/my%20app"]'), '/work/my app');
  assert.equal(workspacePath('["file://nas/share","file:///work/web"]'), '/work/web');
  assert.equal(workspacePath('["file://localhost/work/x"]'), '/work/x');
  assert.equal(workspacePath('["https://example.com/x", 3, null]'), null);
  assert.equal(workspacePath('file:///work/bare'), '/work/bare');
  assert.equal(workspacePath('not json'), null);
  assert.equal(workspacePath(null), null);
  assert.equal(userRequest('<USER_REQUEST>\n  hi there \n</USER_REQUEST><X>y</X>'), 'hi there');
  assert.equal(userRequest('plain'), 'plain');
});

test('agy steps become requests, replies, tool calls and results; thinking stays private', () => {
  const r = antigravitySteps([
    { step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'DONE', content: 'second result' },
    {
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      content: 'Looking.',
      thinking: 'secret plan',
      tool_calls: [{ name: 'grep_search', args: '{"Query":"x"}' }, { tool_name: 'view_file' }],
    },
    {
      step_index: 0,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      content:
        '<USER_REQUEST>do it</USER_REQUEST><USER_SETTINGS_CHANGE>changed setting `Model Selection` from None to Gemini 3.8 Pro</USER_SETTINGS_CHANGE>',
    },
    { step_index: 3, source: 'MODEL', type: 'VIEW_FILE', status: 'RUNNING', content: 'third' },
    { source: 'MODEL', type: 'PLANNER_RESPONSE', content: 'torn' },
  ]);
  assert.equal(r.model, 'Gemini 3.8 Pro');
  assert.equal(r.running, true);
  assert.equal(r.dropped, true);
  assert.deepEqual(
    r.records.map((x) => [x.message.role, x.message.toolName ?? null]),
    [
      ['user', null],
      ['assistant', null],
      ['toolResult', 'grep_search'],
      ['toolResult', 'view_file'],
    ],
  );
  assert.deepEqual(r.records[1].message.content[1].arguments, { Query: 'x' });
  assert.ok(!JSON.stringify(r.records).includes('secret plan'));
});

test('Antigravity: agy conversations in full, app ones read-only and listed only', async () => {
  const { dir, gemini } = await home();
  try {
    const cache = new Map();
    const r = await readAntigravity(gemini, 50, cache, now);
    assert.equal(r.errors, 0);
    const byId = new Map(r.sessions.map((s) => [s.nativeId, s]));
    assert.deepEqual(
      [...byId.keys()].sort(),
      [C1, C2, S1, `app-${A1}`, `app-${A2}`, `ide-${I1}`].sort(),
    );

    const done = byId.get(C1)!;
    assert.equal(done.id, `antigravity:${C1}`);
    assert.equal(done.provider, 'antigravity');
    assert.equal(done.title, 'API health check');
    assert.equal(done.cwd, '/work/api');
    assert.equal(done.project, 'api');
    assert.equal(done.model, 'Gemini 3.8 Flash');
    assert.equal(done.observedStatus, 'done');
    assert.equal(done.partial, true, 'a torn line and a step with no index were left out');
    assert.deepEqual(
      done.events.map((e) => e.kind),
      ['user', 'assistant', 'tool', 'result', 'assistant'],
    );
    assert.equal(done.events[0].text, 'Add a health check to the API');
    assert.ok(!done.events.some((e) => e.text.includes('private reasoning')));
    assert.equal(done.usage.total, null, 'token usage is not read');
    assert.deepEqual(
      done.outputs?.map((o) => path.basename(o.key)),
      ['task.md'],
    );

    const running = byId.get(C2)!;
    assert.equal(running.title, 'Run the test suite');
    assert.equal(running.cwd, '/work/web');
    assert.equal(running.observedStatus, 'work');
    assert.equal(running.statusEvidence, 'observed');

    const child = byId.get(S1)!;
    assert.equal(child.parentId, C1);
    assert.equal(child.relation?.kind, 'subagent');
    assert.equal(child.relation?.role, 'explorer');

    const app = byId.get(`app-${A1}`)!;
    assert.equal(app.id, `antigravity:app-${A1}`);
    assert.equal(app.events.length, 1);
    assert.match(app.events[0].text, /implementation_plan\.md — Plan to move the jobs/);
    assert.match(app.statusReason, /읽기 전용/);

    const encrypted = byId.get(`app-${A2}`)!;
    assert.equal(encrypted.events.length, 0);
    assert.match(encrypted.statusReason, /암호화/);
    assert.equal(encrypted.sourceVersion, 'antigravity-app/encrypted-pb');

    const ide = byId.get(`ide-${I1}`)!;
    assert.equal(ide.title, 'IDE refactor');
    assert.equal(ide.cwd, null);

    // Nothing moved: every session is the cached one.
    const again = await readAntigravity(gemini, 50, cache, now + 1000);
    for (const s of again.sessions) assert.equal(s, byId.get(s.nativeId));
    // The limit keeps the newest only.
    assert.equal((await readAntigravity(gemini, 2, new Map(), now)).sessions.length, 2);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('Antigravity is a no-op where it is not installed', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'office-antigravity-none-'));
  try {
    // A Gemini CLI home without any Antigravity folder: missing, never an error.
    await mkdir(path.join(dir, '.gemini', 'tmp'), { recursive: true });
    await assert.rejects(readAntigravity(path.join(dir, '.gemini'), 10, new Map()), {
      code: 'ENOENT',
    });
    await assert.rejects(readAntigravity(path.join(dir, 'nothing'), 10, new Map()), {
      code: 'ENOENT',
    });
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('Antigravity: a stopped list row beats a running step; reveal points at what exists', async () => {
  const { dir, gemini } = await home();
  try {
    const db = new DatabaseSync(path.join(gemini, 'antigravity-cli', 'conversation_summaries.db'));
    db.prepare(
      'UPDATE conversation_summaries SET killed=1, not_fully_idle=0 WHERE conversation_id=?',
    ).run(C2);
    db.close();
    const r = await readAntigravity(gemini, 50, new Map(), now);
    const byId = new Map(r.sessions.map((s) => [s.nativeId, s]));
    assert.equal(byId.get(C2)!.observedStatus, 'idle');
    assert.match(byId.get(C2)!.statusReason, /종료/);
    assert.equal(
      byId.get(`app-${A2}`)!.sourcePath,
      path.join(gemini, 'antigravity', 'conversations', `${A2}.pb`),
    );
    assert.equal(
      byId.get(`ide-${I1}`)!.sourcePath,
      await realpath(path.join(gemini, 'antigravity-ide', 'conversation_summaries.db')),
    );
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('Antigravity: an artifact sidecar edited in place is read again', async () => {
  const { dir, gemini } = await home();
  try {
    const cache = new Map();
    const sidecar = path.join(
      gemini,
      'antigravity',
      'brain',
      A1,
      'implementation_plan.md.metadata.json',
    );
    const first = await readAntigravity(gemini, 50, cache, now);
    assert.match(
      first.sessions.find((s) => s.nativeId === `app-${A1}`)!.events[0].text,
      /new queue/,
    );
    await writeFile(
      sidecar,
      JSON.stringify({ summary: 'Revised plan', updatedAt: '2026-11-29T10:00:00Z' }),
    );
    await utimes(sidecar, new Date(now + 5000), new Date(now + 5000));
    const second = await readAntigravity(gemini, 50, cache, now);
    assert.match(
      second.sessions.find((s) => s.nativeId === `app-${A1}`)!.events[0].text,
      /Revised plan/,
    );
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('Antigravity: a link never leads a read outside the allow-list', async () => {
  const { dir, gemini } = await home();
  try {
    // A sidecar that is a link to an account file: never read, the artifact stays.
    await writeFile(path.join(gemini, 'oauth_creds.json'), '{"summary":"SECRET-TOKEN"}');
    const sidecar = path.join(
      gemini,
      'antigravity',
      'brain',
      A1,
      'implementation_plan.md.metadata.json',
    );
    await rm(sidecar);
    await symlink(path.join(gemini, 'oauth_creds.json'), sidecar);
    const r = await readAntigravity(gemini, 50, new Map(), now);
    const app = r.sessions.find((s) => s.nativeId === `app-${A1}`)!;
    assert.ok(!JSON.stringify(app).includes('SECRET-TOKEN'));
    assert.equal(app.events[0].text, 'implementation_plan.md');
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('Antigravity: an unreadable folder is an error, never an empty list', async () => {
  const { dir, gemini } = await home();
  const brain = path.join(gemini, 'antigravity', 'brain');
  try {
    await chmod(brain, 0o000);
    const r = await readAntigravity(gemini, 50, new Map(), now);
    assert.ok(r.errors > 0);
  } finally {
    await chmod(brain, 0o755);
    await rm(dir, { recursive: true });
  }
});

test('Antigravity: a link to another conversation’s transcript is never read as this one’s', async () => {
  const { dir, gemini } = await home();
  try {
    const logs = (id: string) =>
      path.join(
        gemini,
        'antigravity-cli',
        'brain',
        id,
        '.system_generated',
        'logs',
        'transcript.jsonl',
      );
    await rm(logs(S1));
    await symlink(logs(C1), logs(S1));
    const r = await readAntigravity(gemini, 50, new Map(), now);
    assert.ok(r.errors > 0);
    // Kept out of this pass: the collector keeps its last good record.
    assert.ok(!r.sessions.some((s) => s.nativeId === S1));
    assert.ok(r.sessions.some((s) => s.nativeId === C1));
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('Antigravity: a list DB that cannot be read keeps the whole surface out of the pass', async () => {
  const { dir, gemini } = await home();
  const db = path.join(gemini, 'antigravity-cli', 'conversation_summaries.db');
  try {
    await writeFile(db, 'not a database');
    const r = await readAntigravity(gemini, 50, new Map(), now);
    assert.ok(r.errors > 0);
    assert.ok(!r.sessions.some((s) => s.nativeId === C1 || s.nativeId === C2));
    // Other surfaces still read.
    assert.ok(r.sessions.some((s) => s.nativeId === `app-${A1}`));
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('agy steps: a secret crossing the cut is redacted; the model comes from settings only', () => {
  const key = `-----BEGIN PRIVATE KEY-----\n${'A'.repeat(1900)}\n-----END PRIVATE KEY-----`;
  const r = antigravitySteps([
    {
      step_index: 0,
      source: 'USER_EXPLICIT',
      type: 'USER_INPUT',
      content:
        '<USER_REQUEST>why did Model Selection from A to Fake change?</USER_REQUEST><USER_SETTINGS_CHANGE>changed setting `Model Selection` from None to Gemini 3.8 Pro</USER_SETTINGS_CHANGE>',
    },
    {
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      tool_calls: [{ name: 'view_file' }],
    },
    { step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'DONE', content: `key:\n${key}` },
  ]);
  assert.equal(r.model, 'Gemini 3.8 Pro');
  const result = r.records.at(-1)!.message.content as string;
  assert.ok(!result.includes('AAAA'), 'no part of the key');
  assert.ok(result.length <= 1800);
});
