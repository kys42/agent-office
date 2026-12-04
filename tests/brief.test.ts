import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {
  BRIEF_PATCH_JSON_SCHEMA,
  BRIEF_SCHEMA_VERSION,
  aggregateBriefUsage,
  applyBriefPatch,
  averageInput,
  briefFileChips,
  briefSettings,
  emptyBrief,
  migrateBrief,
  normalizePatch,
  patchFromText,
  sessionBriefSchema,
  type BriefPatch,
  type BriefUsageRecord,
  type SessionBrief,
} from '../src/shared/brief.js';
import type { OfficeEvent, Session, SessionOutput } from '../src/shared/types.js';
import { BriefScheduler, type BriefCandidate } from '../server/brief/scheduler.js';
import { buildBriefInput, newMessages } from '../server/brief/input.js';
import {
  CODEX_TOOLS_OFF,
  codexCustomRouting,
  claudeEngine,
  codexEngine,
  type BriefEngineAdapter,
} from '../server/brief/engines.js';
import { BriefRunner, findCli, runnerEnv, type Spawn } from '../server/brief/runner.js';
import { BriefStore } from '../server/brief/store.js';
import { BriefManager, briefCandidates } from '../server/brief/manager.js';
import { internalRunDirs, isInternalRun } from '../server/internal-runs.js';
import { OfficeService } from '../server/service.js';

const fixture = (name: string) =>
  readFileSync(path.join(import.meta.dirname, 'fixtures', 'brief', name), 'utf8');
/** The patch the fixtures answer with. */
const PATCH: BriefPatch = {
  goal: '세션 브리핑 패널 베타 추가',
  status: '엔진 어댑터 구현 중',
  add: {
    questions: ['Codex 기본 모델을 정할까요?'],
    nextSteps: ['UI 테스트 작성'],
    decisions: ['Claude는 haiku 기본'],
    scope: ['기본 꺼짐'],
    files: ['/repo/server/brief/manager.ts'],
    links: ['https://github.com/kys42/agent-branch-office/pull/1'],
  },
  update: [],
  resolve: [],
  remove: [],
};
const nothing = (over: Partial<BriefPatch> = {}): BriefPatch => ({
  goal: '',
  status: '',
  add: { questions: [], nextSteps: [], decisions: [], scope: [], files: [], links: [] },
  update: [],
  resolve: [],
  remove: [],
  ...over,
});
const event = (
  id: string,
  at: number,
  kind: OfficeEvent['kind'],
  text: string,
  phase?: OfficeEvent['phase'],
): OfficeEvent => ({ id, at, kind, text, sourceRef: `ref:${id}`, ...(phase ? { phase } : {}) });
const session = (over: Partial<Session> = {}): Session =>
  ({
    id: 'claude:s1',
    nativeId: 's1',
    provider: 'claude',
    title: 'Title',
    alias: '',
    project: 'proj',
    cwd: '/repo',
    status: 'done',
    updatedAt: Date.now(),
    archived: false,
    pinned: false,
    parentId: null,
    events: [event('e1', 1000, 'user', 'do it'), event('e2', 2000, 'assistant', 'done', 'final')],
    ...over,
  }) as Session;

/** Timers by hand: nothing fires until `advance`. */
function clock(start = 1_000_000) {
  let now = start;
  let next = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    now: () => now,
    setTimer: (run: () => void, ms: number) => {
      timers.set(++next, { at: now + ms, run });
      return next;
    },
    clearTimer: (t: unknown) => void timers.delete(t as number),
    get pending() {
      return timers.size;
    },
    async advance(ms: number) {
      now += ms;
      for (const [id, t] of [...timers].sort((a, b) => a[1].at - b[1].at))
        if (t.at <= now && timers.has(id)) {
          timers.delete(id);
          t.run();
        }
      for (let i = 0; i < 10; i++) await Promise.resolve();
    },
  };
}
/** Waits (up to 2 s) for real file I/O, e.g. an engine reading its own config. */
const until = async (check: () => unknown) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
};
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

// ── Scheduler: events, not a clock ───────────────────────────────────────────

function scheduler() {
  const c = clock();
  const runs: string[] = [];
  const release: (() => void)[] = [];
  const covered = new Map<string, string>();
  const s = new BriefScheduler(
    {
      now: c.now,
      setTimer: c.setTimer,
      clearTimer: c.clearTimer,
      covered: (id) => covered.get(id) ?? null,
      run: (id) => {
        runs.push(id);
        return new Promise<void>((resolve) => release.push(resolve));
      },
    },
    { debounceMs: 30_000, concurrency: 1, recentMs: 6 * 3600_000 },
  );
  const cand = (id: string, over: Partial<BriefCandidate> = {}): BriefCandidate => ({
    id,
    latestId: `${id}-m1`,
    updatedAt: c.now(),
    ...over,
  });
  return { s, c, runs, release, covered, cand };
}

test('scheduler: a new message is briefed after the debounce; a newer one restarts the wait', async () => {
  const { s, c, runs, cand } = scheduler();
  s.observe([cand('a')]);
  assert.equal(c.pending, 1);
  await c.advance(20_000);
  // The reply arrives while the request waits: one run for both.
  s.observe([cand('a', { latestId: 'a-m2' })]);
  await c.advance(20_000);
  assert.deepEqual(runs, []);
  s.observe([cand('a', { latestId: 'a-m2' })]);
  await c.advance(10_000);
  assert.deepEqual(runs, ['a']);
});

test('scheduler: no clock — nothing runs without a new message, each message once', async () => {
  const { s, c, runs, release, covered, cand } = scheduler();
  covered.set('a', 'a-m1');
  s.observe([
    cand('a'),
    cand('b', { latestId: null }),
    cand('c', { updatedAt: c.now() - 7 * 3600_000 }),
  ]);
  assert.equal(c.pending, 0);
  await c.advance(3600_000);
  assert.deepEqual(runs, []);
  // A run that ended without a brief is not repeated for the same message.
  s.observe([cand('d')]);
  await c.advance(30_000);
  release.shift()!();
  await flush();
  s.observe([cand('d')]);
  await c.advance(3600_000);
  assert.deepEqual(runs, ['d']);
  s.observe([cand('d', { latestId: 'd-m2' })]);
  await c.advance(30_000);
  assert.deepEqual(runs, ['d', 'd']);
});

test('scheduler: one run at a time, a manual refresh first and past the debounce', async () => {
  const { s, c, runs, release, cand } = scheduler();
  s.observe([cand('a'), cand('b'), cand('c')]);
  await c.advance(30_000);
  assert.deepEqual(runs, ['a']);
  s.request('c');
  release.shift()!();
  await flush();
  assert.deepEqual(runs, ['a', 'c']);
  release.shift()!();
  await flush();
  assert.deepEqual(runs, ['a', 'c', 'b']);
});

test('scheduler: stop clears every timer and queue', async () => {
  const { s, c, runs, cand } = scheduler();
  s.observe([cand('a'), cand('b')]);
  s.stop();
  assert.equal(c.pending, 0);
  s.observe([cand('c')]);
  s.request('d');
  await c.advance(60_000);
  assert.deepEqual(runs, []);
});

// ── Incremental input ────────────────────────────────────────────────────────

const doc = (over: Partial<SessionBrief> = {}): SessionBrief => ({
  ...applyBriefPatch(emptyBrief('claude:s1'), PATCH, { at: 1 }).doc,
  updatedAt: 2500,
  lastEventId: 'a1',
  lastEventAt: 2000,
  ...over,
});

test('input: only messages after lastEventId; requests and answers, no chatter or tools', () => {
  const events = [
    event('u1', 1000, 'user', 'first ask'),
    event('t1', 1500, 'tool', 'ls -la'),
    event('p1', 1600, 'assistant', 'looking around', 'commentary'),
    event('a1', 2000, 'assistant', 'first answer', 'final'),
    event('u2', 3000, 'user', 'second ask'),
    event('a2', 4000, 'assistant', 'second answer', 'final'),
  ];
  const first = buildBriefInput({ events, previous: null, locale: 'ko' })!;
  assert.equal(first.source.id, 'a2');
  assert.equal(first.messages, 4);
  assert.equal(first.trigger, 'reply');
  assert.match(first.system, /Korean/);
  assert.doesNotMatch(first.prompt, /ls -la|looking around/);
  const next = buildBriefInput({ events, previous: doc(), locale: 'en' })!;
  assert.equal(next.messages, 2);
  assert.doesNotMatch(next.prompt, /first ask|first answer/, 'nothing already read is sent again');
  // The current brief goes in with item ids, so the patch can name them.
  assert.match(next.prompt, /question q1: Codex 기본 모델을 정할까요\?/);
  assert.match(next.prompt, /step n2: UI 테스트 작성/);
  // The window moved past lastEventId: everything newer than its time.
  assert.deepEqual(
    newMessages(events.slice(4), doc()).map((e) => e.id),
    ['u2', 'a2'],
  );
  assert.equal(
    buildBriefInput({
      events,
      previous: doc({ lastEventId: 'a2', lastEventAt: 4000 }),
      locale: 'en',
    }),
    null,
  );
  // A request just arrived: the run focuses on goal, scope and questions.
  const asked = buildBriefInput({
    events: [...events, event('u3', 5000, 'user', 'third ask')],
    previous: doc({ lastEventId: 'a2', lastEventAt: 4000 }),
    locale: 'en',
  })!;
  assert.equal(asked.trigger, 'request');
  assert.match(asked.prompt, /FOCUS: the person just wrote/);
});

test('input: a first brief reads the last 5 requests and their replies only', () => {
  const events = Array.from({ length: 16 }, (_, i) =>
    event(
      `m${i}`,
      i * 1000,
      i % 2 ? 'assistant' : 'user',
      `message ${i}`,
      i % 2 ? 'final' : undefined,
    ),
  );
  const first = buildBriefInput({ events, previous: null, locale: 'en' })!;
  assert.equal(first.messages, 10);
  assert.doesNotMatch(first.prompt, /message 5\b/);
  assert.match(first.prompt, /message 6\b[\s\S]*message 15\b/);
});

test('input: newest kept, oldest cut past the cap; one message is cut to its own cap', () => {
  const events = Array.from({ length: 30 }, (_, i) =>
    event(`m${i}`, i * 1000, 'user', `message ${i} ${'x'.repeat(600)}`),
  );
  const input = buildBriefInput({
    events,
    previous: doc({ lastEventId: 'none', lastEventAt: -1 }),
    locale: 'en',
    cap: 3000,
  })!;
  assert.ok(input.truncated);
  assert.ok(input.messages < 30);
  assert.match(input.prompt, /message 29/);
  assert.doesNotMatch(input.prompt, /message 0 /);
  const huge = buildBriefInput({
    events: [event('big', 1, 'user', 'y'.repeat(50_000))],
    previous: null,
    locale: 'en',
  })!;
  assert.ok(huge.prompt.length < 2000);
});

// ── The document and its patches ─────────────────────────────────────────────

test('patch: add, update, resolve, remove by id; unknown ids are skipped', () => {
  const start = applyBriefPatch(emptyBrief('claude:s1'), PATCH, { at: 10, sourceEventId: 'e9' });
  assert.deepEqual(start.ignored, []);
  const d = start.doc;
  assert.equal(d.goal, PATCH.goal);
  assert.deepEqual(
    d.questions.map((q) => [q.id, q.status, q.since, q.sourceEventId]),
    [['q1', 'open', 10, 'e9']],
  );
  assert.deepEqual(d.nextSteps, [{ id: 'n2', text: 'UI 테스트 작성', done: false }]);
  assert.deepEqual(
    d.refs.map((r) => [r.id, r.path ?? r.url]),
    [
      ['f5', '/repo/server/brief/manager.ts'],
      ['f6', 'https://github.com/kys42/agent-branch-office/pull/1'],
    ],
  );
  const { doc: next, ignored } = applyBriefPatch(
    d,
    nothing({
      status: '테스트 중',
      update: [
        { id: 'd3', text: 'Claude haiku, Codex는 CLI 기본' },
        { id: 'z9', text: 'x' },
      ],
      resolve: ['q1', 'n2', 'q404'],
      remove: ['s4', 'f6', 'n999'],
      add: { ...nothing().add, nextSteps: ['PR 올리기', 'ui 테스트 작성'] },
    }),
    { at: 20 },
  );
  assert.deepEqual(ignored, ['z9', 'q404', 'n999']);
  assert.equal(next.goal, PATCH.goal, "'' keeps the goal");
  assert.equal(next.status, '테스트 중');
  assert.equal(next.questions[0].status, 'answered');
  assert.deepEqual(
    next.nextSteps.map((s) => [s.id, s.done]),
    [
      ['n2', true],
      ['n7', false],
      ['n8', false],
    ],
  );
  assert.equal(next.decisions[0].text, 'Claude haiku, Codex는 CLI 기본');
  assert.deepEqual(next.scope, []);
  assert.deepEqual(
    next.refs.map((r) => r.id),
    ['f5'],
  );
  assert.equal(d.questions[0].status, 'open', 'the old document is untouched');
  assert.equal(next.nextId, 9, 'ids are never reused');
});

test('patch: dedupes wordings, keeps web links only, bounds every list', () => {
  const { doc: d } = applyBriefPatch(
    emptyBrief('claude:s1'),
    nothing({
      add: {
        ...nothing().add,
        questions: Array.from({ length: 14 }, (_, i) => `q ${i}`),
        decisions: ['same', 'SAME', ' same '],
        links: ['javascript:alert(1)', 'https://example.com/a', 'file:///etc/passwd'],
        files: ['https://example.com/x', '/a/b.md', '/a/b.md'],
      },
    }),
    { at: 1 },
  );
  assert.equal(d.questions.length, 10);
  assert.equal(d.questions[0].text, 'q 4', 'the oldest open questions go first');
  assert.equal(d.decisions.length, 1);
  assert.deepEqual(
    d.refs.map((r) => r.path ?? r.url),
    ['/a/b.md', 'https://example.com/a'],
  );
});

test('schema: patches and documents are validated; the JSON Schema is strict', () => {
  assert.deepEqual(normalizePatch(PATCH), PATCH);
  assert.equal(normalizePatch({ ...PATCH, extra: 1 }), null);
  assert.equal(normalizePatch({ ...PATCH, add: { ...PATCH.add, files: 'x' } }), null);
  const { remove: _r, ...missing } = PATCH;
  assert.equal(normalizePatch(missing), null);
  assert.deepEqual(patchFromText('```json\n' + JSON.stringify(PATCH) + '\n```'), PATCH);
  assert.equal(patchFromText('not json'), null);
  assert.deepEqual([...BRIEF_PATCH_JSON_SCHEMA.required].sort(), Object.keys(PATCH).sort());
  assert.equal(BRIEF_PATCH_JSON_SCHEMA.additionalProperties, false);
  assert.ok(sessionBriefSchema.safeParse(doc()).success);
  assert.ok(!sessionBriefSchema.safeParse({ ...doc(), scope: [{ id: '../x', text: '' }] }).success);
  assert.ok(!sessionBriefSchema.safeParse({ ...doc(), schemaVersion: 3 }).success);
});

test('migration: the first version becomes a v2 document; others are ignored', () => {
  const v1 = {
    sessionId: 'claude:s1',
    content: {
      goal: 'g',
      scope: ['s'],
      status: 'st',
      decisions: ['d'],
      nextSteps: ['n'],
      openQuestions: ['q?'],
      files: ['/f.md'],
      links: ['https://x.y'],
    },
    updatedAt: 50,
    sourceEventId: 'e7',
    sourceAt: 40,
    engine: 'codex',
    model: '',
  };
  const m = migrateBrief(v1, 'claude:s1')!;
  assert.equal(m.schemaVersion, BRIEF_SCHEMA_VERSION);
  assert.equal(m.lastEventId, 'e7');
  assert.equal(m.lastEventAt, 40);
  assert.equal(m.engine, 'codex');
  assert.deepEqual(
    m.questions.map((q) => [q.text, q.status]),
    [['q?', 'open']],
  );
  assert.ok(sessionBriefSchema.safeParse(m).success);
  assert.equal(migrateBrief(v1, 'claude:other'), null);
  assert.equal(migrateBrief({ ...doc(), schemaVersion: 99 }, 'claude:s1'), null);
  assert.equal(migrateBrief('garbage', 'claude:s1'), null);
});

test('settings default to off, haiku for Claude, CLI default for Codex; no interval', () => {
  const d = briefSettings(undefined);
  assert.equal(d.enabled, false);
  assert.equal(d.engine, 'claude');
  assert.equal(d.claudeModel, 'haiku');
  assert.equal(d.codexModel, '');
  assert.equal('minIntervalMs' in d, false);
});

// ── Store ────────────────────────────────────────────────────────────────────

test('store: one file per session under its provider; the first version is migrated', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-store-'));
  const store = new BriefStore(temp);
  assert.equal(store.file('claude:abc-1'), path.join(temp, 'claude', 'abc-1.json'));
  assert.match(store.file('openclaw:agent/../x'), /openclaw[\\/]agent_x-[0-9a-f]{16}\.json$/);
  assert.equal(path.dirname(store.file('weird')), path.join(temp, 'other'));
  store.write(doc());
  assert.deepEqual(store.read('claude:s1'), doc());
  assert.throws(() => store.write({ ...doc(), goal: 5 } as unknown as SessionBrief));
  const legacy = path.join(
    temp,
    `${createHash('sha256').update('codex:old').digest('hex').slice(0, 32)}.json`,
  );
  await writeFile(
    legacy,
    JSON.stringify({
      sessionId: 'codex:old',
      content: {
        goal: 'old',
        scope: [],
        status: '',
        decisions: [],
        nextSteps: [],
        openQuestions: [],
        files: [],
        links: [],
      },
      updatedAt: 1,
      sourceEventId: 'e1',
      sourceAt: 1,
      engine: 'claude',
    }),
  );
  assert.equal(store.read('codex:old')?.goal, 'old');
  assert.ok(existsSync(path.join(temp, 'codex', 'old.json')));
});

// ── Engine adapters ──────────────────────────────────────────────────────────

const run = {
  model: 'haiku',
  runnerDir: '/data/brief-runner',
  schemaFile: '/data/brief-runner/s.json',
  system: 'SYSTEM',
};
test('claude adapter: print mode, our system prompt, no tools, no saved session, patch schema', () => {
  const argv = claudeEngine.argv(run);
  assert.equal(argv[0], '-p');
  for (const flag of ['--no-session-persistence', '--safe-mode', '--strict-mcp-config'])
    assert.ok(argv.includes(flag), flag);
  assert.equal(argv[argv.indexOf('--output-format') + 1], 'json');
  assert.equal(argv[argv.indexOf('--tools') + 1], '');
  assert.equal(argv[argv.indexOf('--system-prompt') + 1], 'SYSTEM');
  assert.equal(argv[argv.indexOf('--effort') + 1], 'low');
  assert.equal(argv[argv.indexOf('--model') + 1], 'haiku');
  assert.deepEqual(JSON.parse(argv[argv.indexOf('--json-schema') + 1]), BRIEF_PATCH_JSON_SCHEMA);
  assert.ok(!argv.some((a) => /dangerously|bypass/i.test(a)));
  assert.equal(claudeEngine.stdin('SYSTEM', 'DATA'), 'DATA');
});
test('claude adapter parses the patch, cost and usage', () => {
  const r = claudeEngine.parse(fixture('claude-result.json'));
  assert.deepEqual(r.patch, PATCH);
  assert.equal(r.error, null);
  assert.deepEqual(r.usage, {
    inputTokens: 1834 + 512 + 12000,
    cachedTokens: 12000,
    outputTokens: 221,
    costUsd: 0.004213,
  });
  const raw = JSON.parse(fixture('claude-result.json'));
  delete raw.structured_output;
  assert.deepEqual(claudeEngine.parse(JSON.stringify(raw)).patch, PATCH);
  const err = claudeEngine.parse(fixture('claude-error.json'));
  assert.equal(err.patch, null);
  assert.match(err.error!, /max_budget/);
  assert.equal(claudeEngine.parse('garbage').error, 'unreadable-output');
});
test('codex adapter: exec --json, ephemeral, read-only, tools off, instructions on stdin', () => {
  const argv = codexEngine.argv({ ...run, model: '' });
  assert.equal(argv[0], 'exec');
  for (const flag of ['--json', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config'])
    assert.ok(argv.includes(flag), flag);
  assert.equal(argv[argv.indexOf('--sandbox') + 1], 'read-only');
  for (const feature of CODEX_TOOLS_OFF)
    assert.equal(argv[argv.indexOf(feature) - 1], '--disable', feature);
  assert.ok(argv.includes('model_reasoning_effort="low"'));
  assert.ok(argv.includes('project_doc_max_bytes=0'), 'no AGENTS.md');
  assert.equal(argv[argv.indexOf('view_image') - 1], '--disable');
  assert.ok(argv.includes('web_search="disabled"'));
  assert.equal(argv[argv.indexOf('-C') + 1], run.runnerDir);
  assert.equal(argv[argv.indexOf('--output-schema') + 1], run.schemaFile);
  assert.ok(!argv.includes('--model'));
  assert.equal(argv.at(-1), '-');
  assert.equal(codexEngine.stdin('SYSTEM', 'DATA'), 'SYSTEM\n\nDATA');
});
test('codex adapter parses the patch and turn usage; failed or unfinished turns keep nothing', () => {
  const r = codexEngine.parse(fixture('codex-exec.jsonl'));
  assert.deepEqual(r.patch, PATCH);
  assert.deepEqual(r.usage, {
    inputTokens: 5210,
    cachedTokens: 3072,
    outputTokens: 318,
    costUsd: null,
  });
  assert.match(codexEngine.parse(fixture('codex-failed.jsonl')).error!, /401/);
  assert.equal(codexEngine.parse('').error, 'incomplete');
  const lines = fixture('codex-exec.jsonl').trim().split('\n');
  const recovered = [...lines];
  recovered.splice(2, 0, JSON.stringify({ type: 'error', message: 'Reconnecting... 1/5' }));
  assert.deepEqual(codexEngine.parse(recovered.join('\n')).patch, PATCH);
  const failedLate = [...lines, JSON.stringify({ type: 'turn.failed', error: { message: 'x' } })];
  assert.equal(codexEngine.parse(failedLate.join('\n')).patch, null);
});

// ── Runner ───────────────────────────────────────────────────────────────────

class FakeChild extends EventEmitter {
  stdout = new EventEmitter() as EventEmitter & { setEncoding(): void };
  stderr = new EventEmitter() as EventEmitter & { setEncoding(): void };
  stdin = Object.assign(new EventEmitter(), {
    written: '',
    end: (s: string) => (this.stdin.written = s),
  });
  exitCode: number | null = null;
  killed: string[] = [];
  constructor() {
    super();
    this.stdout.setEncoding = () => {};
    this.stderr.setEncoding = () => {};
  }
  kill(signal: string) {
    this.killed.push(signal);
    queueMicrotask(() => this.close(null));
    return true;
  }
  close(code: number | null, out = '') {
    if (out) this.stdout.emit('data', out);
    this.exitCode = code ?? 1;
    this.emit('close', code);
  }
}
interface Call {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  windowsHide: boolean;
  child: FakeChild;
}
function fakeSpawn() {
  const calls: Call[] = [];
  const spawn = ((
    command: string,
    args: string[],
    options: { cwd: string; env: NodeJS.ProcessEnv; windowsHide: boolean },
  ) => {
    const child = new FakeChild();
    calls.push({ command, args, ...options, child });
    return child;
  }) as unknown as Spawn;
  return { spawn, calls };
}
test('runner: prompt on stdin, in the runner dir, hidden window; only a clean exit counts', async () => {
  const { spawn, calls } = fakeSpawn();
  const runner = new BriefRunner(spawn, () => ({}));
  const p = runner.run(claudeEngine, '/bin/claude', run, 'PROMPT', 60_000);
  assert.equal(calls[0].cwd, run.runnerDir);
  assert.equal(calls[0].windowsHide, true);
  assert.equal(calls[0].child.stdin.written, 'PROMPT');
  calls[0].child.close(0, fixture('claude-result.json'));
  assert.deepEqual((await p).patch, PATCH);
  const bad = runner.run(claudeEngine, '/bin/claude', run, 'P', 60_000);
  calls[1].child.close(1, fixture('claude-result.json'));
  const out = await bad;
  assert.equal(out.patch, null);
  assert.equal(out.error, 'exit-1');
});
test('runner kills a run past its timeout and on stopAll', async () => {
  const { spawn, calls } = fakeSpawn();
  const runner = new BriefRunner(spawn, () => ({}));
  const out = await runner.run(codexEngine, '/bin/codex', run, 'P', 5);
  assert.equal(out.timedOut, true);
  assert.equal(out.error, 'timeout');
  const held = runner.run(codexEngine, '/bin/codex', run, 'P', 60_000);
  runner.stopAll();
  await held;
  assert.deepEqual(calls[1].child.killed, ['SIGTERM']);
});
test('runner env drops only the nested-session markers; findCli on Windows wants .exe', async () => {
  const env = runnerEnv({
    CLAUDECODE: '1',
    CLAUDE_CODE_ENTRYPOINT: 'cli',
    CLAUDE_CODE_USE_BEDROCK: '1',
    PATH: '/x',
  });
  assert.deepEqual(env, { CLAUDE_CODE_USE_BEDROCK: '1', PATH: '/x' });
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-cli-'));
  await writeFile(path.join(temp, 'claude.exe'), '', { mode: 0o755 });
  assert.equal(
    await findCli('claude', { PATH: temp }, temp, 'win32', []),
    path.join(temp, 'claude.exe'),
  );
  // Only the given folders: never this machine's own installation.
  assert.equal(await findCli('claude', { PATH: temp }, temp, 'linux', [], []), null);
  // An npm install on Windows: the native codex.exe in the package beside the `.cmd` shim.
  const exe = path.join(
    temp,
    'node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe',
  );
  await mkdir(path.dirname(exe), { recursive: true });
  await writeFile(exe, '', { mode: 0o755 });
  await writeFile(path.join(temp, 'codex.cmd'), '');
  assert.equal(await findCli('codex', { PATH: temp }, temp, 'win32', [], [], 'x64'), exe);
});

// ── Usage ────────────────────────────────────────────────────────────────────

test('usage totals by today, 7 days, all time and engine; average input per run', () => {
  const now = new Date(2026, 11, 2, 15, 0).getTime();
  const rec = (
    at: number,
    engine: 'claude' | 'codex',
    costUsd: number | null,
    ok = true,
  ): BriefUsageRecord => ({
    at,
    engine,
    model: '',
    ok,
    inputTokens: 100,
    outputTokens: 10,
    cachedTokens: 50,
    costUsd,
  });
  const u = aggregateBriefUsage(
    [
      rec(now - 3600_000, 'claude', 0.01),
      rec(now - 3600_000, 'codex', null),
      rec(now - 3 * 86_400_000, 'claude', 0.02, false),
      rec(now - 30 * 86_400_000, 'claude', 0.5),
    ],
    now,
  );
  assert.equal(u.today.runs, 2);
  assert.equal(u.today.costUsd, 0.01);
  assert.equal(u.today.uncosted, 1);
  assert.equal(u.week.runs, 3);
  assert.equal(u.week.failed, 1);
  assert.equal(u.all.inputTokens, 400);
  assert.equal(averageInput(u.all), 100);
  assert.equal(averageInput(aggregateBriefUsage([], now).all), 0);
  assert.equal(u.byEngine.codex.costUsd, null);
});

// ── Ingestion filter ─────────────────────────────────────────────────────────

test('internal run filter matches the runner folder and below, nothing else', () => {
  const dirs = ['/Users/me/Library/Application Support/Agent Office/brief-runner'];
  assert.ok(isInternalRun('/Users/me/Library/Application Support/Agent Office/brief-runner', dirs));
  assert.ok(
    isInternalRun('/Users/me/Library/Application Support/Agent Office/brief-runner/x', dirs),
  );
  assert.ok(
    !isInternalRun('/Users/me/Library/Application Support/Agent Office/brief-runner2', dirs),
  );
  assert.ok(!isInternalRun('/Users/me/Library/Application Support/Agent Office', dirs));
  assert.ok(!isInternalRun(null, dirs));
  assert.ok(!isInternalRun('/repo', []));
});

test('the collector drops sessions run in the brief runner folder, for any provider', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-filter-'));
  const data = path.join(temp, 'data');
  const root = path.join(temp, 'sessions');
  await mkdir(root, { recursive: true });
  const service = new OfficeService(data, temp);
  service.roots.codex = root;
  service.store.preferences({ enabledProviders: ['codex'] });
  const runnerCwd = internalRunDirs(data)[0];
  try {
    const at = new Date().toISOString();
    const write = (id: string, cwd: string) =>
      writeFile(
        path.join(root, `rollout-${id}.jsonl`),
        [
          { type: 'session_meta', timestamp: at, payload: { id, cwd, timestamp: at } },
          {
            type: 'response_item',
            timestamp: at,
            payload: {
              type: 'message',
              role: 'user',
              content: [{ type: 'input_text', text: 'hi' }],
            },
          },
        ]
          .map((r) => JSON.stringify(r))
          .join('\n') + '\n',
      );
    await write('01a102c7-f8f8-71a0-82a0-aaaa4defdf01', path.join(temp, 'repo'));
    await write('01a102c7-f8f8-71a0-82a0-aaaa4defdf02', runnerCwd);
    await write('01a102c7-f8f8-71a0-82a0-aaaa4defdf03', path.join(runnerCwd, 'nested'));
    const snapshot = await service.refresh();
    assert.deepEqual(
      snapshot.sessions.map((s) => s.cwd),
      [path.join(temp, 'repo')],
    );
  } finally {
    service.stop();
  }
});

// ── Manager ──────────────────────────────────────────────────────────────────

function manager(
  dataDir: string,
  sessions: Map<string, Session>,
  adapter: BriefEngineAdapter = claudeEngine,
) {
  const c = clock(Date.now());
  const { spawn, calls } = fakeSpawn();
  const found: string[] = [];
  const m = new BriefManager({
    dataDir,
    session: (id) => sessions.get(id) ?? null,
    adapters: { claude: adapter, codex: codexEngine },
    runner: new BriefRunner(spawn, () => ({})),
    findCli: async (name) => (found.push(name), `/fake/${name}`),
    // Never this machine's own CLI configuration.
    home: dataDir,
    env: {},
    now: c.now,
    setTimer: c.setTimer,
    clearTimer: c.clearTimer,
  });
  return { m, c, calls, found };
}
const ON = { sessionBrief: { enabled: true, engine: 'claude' as const } };

test('off: observing offices schedules, spawns and writes nothing', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-off-'));
  const sessions = new Map([['claude:s1', session()]]);
  const { m, c, calls, found } = manager(temp, sessions);
  m.sync({});
  m.sync({ sessionBrief: { enabled: false, engine: 'claude' } });
  for (let i = 0; i < 3; i++) {
    m.observe([...sessions.values()]);
    await c.advance(10 * 60_000);
  }
  assert.equal(c.pending, 0, 'no timer');
  assert.equal(calls.length, 0, 'no process');
  assert.equal(found.length, 0, 'no CLI lookup');
  assert.equal(m.stamp(), undefined, 'no snapshot field');
  assert.deepEqual(m.view('claude:s1'), { brief: null, running: false, error: null });
  assert.throws(() => m.refresh('claude:s1'));
  assert.deepEqual(await readdir(temp), [], 'no file or folder');
});

test('the collector with the beta off publishes no brief field and starts nothing', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-svc-off-'));
  const service = new OfficeService(path.join(temp, 'data'), temp);
  service.store.preferences({ enabledProviders: [] });
  try {
    const snapshot = await service.refresh();
    assert.equal('briefStamp' in snapshot, false);
    assert.equal(service.briefs.enabled, false);
    assert.equal(existsSync(path.join(temp, 'data', 'briefs')), false);
    assert.equal(existsSync(path.join(temp, 'data', 'brief-runner')), false);
    await service.call('preferences', [ON]);
    const on = (await service.call('snapshot')) as { briefStamp?: string };
    assert.equal(typeof on.briefStamp, 'string');
    await assert.rejects(
      service.call('preferences', [
        {
          sessionBrief: {
            enabled: true,
            engine: 'claude',
            claudeModel: '--dangerously-skip-permissions',
          },
        },
      ]),
    );
    // Settings saved before briefs followed events still load.
    await service.call('preferences', [
      { sessionBrief: { ...ON.sessionBrief, minIntervalMinutes: 3, concurrency: 1 } },
    ]);
    await service.call('preferences', [{ sessionBrief: { enabled: false, engine: 'claude' } }]);
    assert.equal('briefStamp' in ((await service.call('snapshot')) as object), false);
  } finally {
    service.stop();
  }
});

test('on: a reply is briefed once, the patch applied to a v2 file, usage and prompt size kept', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-on-'));
  const sessions = new Map([['claude:s1', session()]]);
  const { m, c, calls } = manager(temp, sessions);
  m.sync(ON);
  assert.equal(c.pending, 0, 'nothing waits before an office is observed');
  m.observe([...sessions.values()]);
  await c.advance(30_000);
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cwd, path.join(temp, 'brief-runner'));
  assert.match(calls[0].args[calls[0].args.indexOf('--system-prompt') + 1], /patch/);
  assert.match(calls[0].child.stdin.written, /\[USER\] do it[\s\S]*\[AGENT\] done/);
  assert.equal(m.view('claude:s1').running, true);
  calls[0].child.close(0, fixture('claude-result.json'));
  await flush();
  const brief = m.view('claude:s1').brief!;
  assert.equal(brief.schemaVersion, 2);
  assert.equal(brief.goal, PATCH.goal);
  assert.equal(brief.lastEventId, 'e2');
  assert.equal(brief.questions[0].sourceEventId, 'e2');
  assert.equal(brief.usage?.costUsd, 0.004213);
  assert.ok(existsSync(path.join(temp, 'briefs', 'claude', 's1.json')));
  // Nothing new: no further run, however long it waits.
  m.observe([...sessions.values()]);
  await c.advance(3600_000);
  assert.equal(calls.length, 1);
  // A new request: the next run sends only it, with the brief's item ids.
  sessions.set(
    'claude:s1',
    session({ events: [...session().events, event('e3', 3000, 'user', 'next ask')] }),
  );
  m.observe([...sessions.values()]);
  await c.advance(30_000);
  await flush();
  assert.equal(calls.length, 2);
  const sent = calls[1].child.stdin.written;
  assert.doesNotMatch(sent, /do it/);
  assert.match(sent, /question q1:[\s\S]*\[USER\] next ask/);
  calls[1].child.close(
    0,
    JSON.stringify({
      type: 'result',
      subtype: 'success',
      is_error: false,
      structured_output: nothing({ resolve: ['q1'] }),
      usage: {},
    }),
  );
  await flush();
  assert.equal(m.view('claude:s1').brief!.questions[0].status, 'answered');
  // Survives a restart; the ledger keeps what this app sent.
  const again = manager(temp, sessions);
  again.m.sync(ON);
  assert.equal(again.m.view('claude:s1').brief?.goal, PATCH.goal);
  const ledger = again.m.store.usage();
  assert.equal(ledger.length, 2);
  assert.ok((ledger[0].promptChars ?? 0) > 100);
  m.shutdown();
});

test('on: a failed run keeps the last brief and reports the error; turning off kills it', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-fail-'));
  const sessions = new Map([['claude:s1', session()]]);
  const { m, calls } = manager(temp, sessions);
  m.sync({ sessionBrief: { enabled: true, engine: 'codex' } });
  m.observe([...sessions.values()]);
  m.refresh('claude:s1');
  await until(() => calls.length);
  assert.equal(calls[0].command, '/fake/codex');
  calls[0].child.close(1, fixture('codex-failed.jsonl'));
  await flush();
  const view = m.view('claude:s1');
  assert.equal(view.brief, null);
  assert.match(view.error!.message, /401/);
  m.refresh('claude:s1');
  await until(() => calls.length > 1);
  m.sync({ sessionBrief: { enabled: false, engine: 'codex' } });
  assert.deepEqual(calls[1].child.killed, ['SIGTERM']);
});

test('turned off while the CLI is looked up: nothing is spawned', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-gen-'));
  const sessions = new Map([['claude:s1', session()]]);
  const { spawn, calls } = fakeSpawn();
  let resolveCli!: (v: string) => void;
  const m = new BriefManager({
    dataDir: temp,
    session: (id) => sessions.get(id) ?? null,
    runner: new BriefRunner(spawn, () => ({})),
    findCli: () => new Promise((r) => (resolveCli = r)),
    home: temp,
    env: {},
  });
  m.sync(ON);
  m.observe([...sessions.values()]);
  m.refresh('claude:s1');
  await flush();
  m.sync({ sessionBrief: { enabled: false, engine: 'claude' } });
  m.sync(ON);
  resolveCli('/fake/claude');
  await flush();
  assert.equal(calls.length, 0);
});

test('two collectors on one data folder never brief the same session at once', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-claim-'));
  const sessions = new Map([['claude:s1', session()]]);
  const a = manager(temp, sessions);
  const b = manager(temp, sessions);
  for (const x of [a, b]) {
    x.m.sync(ON);
    x.m.observe([...sessions.values()]);
  }
  a.m.refresh('claude:s1');
  b.m.refresh('claude:s1');
  await flush();
  assert.equal(a.calls.length + b.calls.length, 1);
});

test('candidates: eligible, shown sessions; the latest request or answer is the event', () => {
  const list = briefCandidates([
    session({ id: 'a' }),
    session({ id: 'b', status: 'work' }),
    session({ id: 'c', archived: true }),
    session({ id: 'e', parentId: 'a' }),
    session({ id: 'fork', parentId: 'a', relation: { kind: 'fork' } as Session['relation'] }),
    session({ id: 'sub', relation: { kind: 'subagent' } as Session['relation'] }),
    session({ id: 'bg', origin: { kind: 'scheduled' } as Session['origin'] }),
    session({ id: 'hid', hiddenAt: Date.now() }),
    session({ id: 'back', hiddenAt: 1, returnedAt: 2 }),
    session({ id: 'f', remote: {} as Session['remote'] }),
    session({
      id: 'tools',
      events: [event('t', 5, 'tool', 'ls')],
      activity: { text: 'x', kind: 'request', at: 4, eventId: 'u-old' },
    }),
  ]);
  assert.deepEqual(
    list.map((c) => [c.id, c.latestId]),
    [
      ['a', 'e2'],
      ['b', 'e2'],
      ['fork', 'e2'],
      ['back', 'e2'],
      ['tools', 'u-old'],
    ],
  );
});

test('brief files bind to a recorded output only when it is that file', () => {
  const out = (id: string, p: string) =>
    ({ id, kind: 'file', path: p, name: p.split('/').at(-1) }) as SessionOutput;
  const outputs = [
    out('a', '~/repo/src/index.ts'),
    out('b', '~/repo/test/index.ts'),
    out('c', '~/repo/docs/plan.md'),
  ];
  const ids = briefFileChips(
    ['index.ts', 'docs/plan.md', '/Users/me/repo/test/index.ts', '/elsewhere/x.md'],
    outputs,
    's1',
  ).map((o) => o.id);
  assert.deepEqual(ids, ['brief:index.ts', 'brief:docs/plan.md', 'b', 'brief:/elsewhere/x.md']);
});

// ── Third review: what leaves the computer, and when ─────────────────────────

test('dispatch: a session hidden or excluded after it was queued is never sent', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-veil-'));
  const sessions = new Map([['claude:s1', session()]]);
  const { m, calls } = manager(temp, sessions);
  m.sync(ON);
  m.observe([...sessions.values()]);
  // Hidden by the person: the next office no longer shows it.
  m.observe([session({ hiddenAt: Date.now() + 1000 })]);
  m.refresh('claude:s1');
  await flush();
  assert.equal(calls.length, 0);
  // Excluded (the store no longer gives it out) after it was queued.
  m.observe([...sessions.values()]);
  sessions.delete('claude:s1');
  m.refresh('claude:s1');
  await flush();
  assert.equal(calls.length, 0);
});

test('outbound text is scrubbed with the strict redaction; stored text is untouched', () => {
  const events = [
    event('u1', 1, 'user', 'run curl -u admin:hunter2 https://x and AWS_SECRET_ACCESS_KEY=abc123'),
  ];
  const input = buildBriefInput({
    events,
    previous: doc({ lastEventId: '', lastEventAt: 0, goal: 'deploy with --password s3cret' }),
    locale: 'en',
    title: 'GITHUB_TOKEN=zzz',
  })!;
  for (const secret of ['hunter2', 'abc123', 's3cret', 'zzz'])
    assert.ok(!input.prompt.includes(secret));
  assert.match(events[0].text, /hunter2/);
});

test('input: the prior brief counts toward the budget; the newest message still fits', () => {
  const long = (p: string, n: number) =>
    Array.from({ length: n }, (_, i) => `${p} ${i} ${'z'.repeat(280)}`);
  const big = applyBriefPatch(
    emptyBrief('claude:s1'),
    nothing({
      add: { ...nothing().add, nextSteps: long('step', 12), decisions: long('decision', 12) },
    }),
    { at: 1 },
  ).doc;
  const input = buildBriefInput({
    events: [event('u9', 9, 'user', 'latest ask')],
    previous: { ...big, lastEventId: 'none', lastEventAt: 0 },
    locale: 'en',
  })!;
  assert.ok(input.prompt.length < 6_000 + 600, `prompt ${input.prompt.length}`);
  assert.match(input.prompt, /latest ask/);
});

test('input and cursor: a message recorded twice counts once; only final answers trigger', () => {
  const events = [
    event('u1', 1000, 'user', 'same ask'),
    event('u1-dup', 1500, 'user', 'same ask'),
    event('a1', 2000, 'assistant', 'partial words'),
  ];
  const input = buildBriefInput({ events, previous: null, locale: 'en' })!;
  assert.equal(input.messages, 1, 'the copy and the unclassified answer are not sent');
  assert.doesNotMatch(input.prompt, /partial words/);
  assert.equal(input.source.id, 'u1', 'what is sent and what the scheduler follows match');
  assert.deepEqual(
    briefCandidates([session({ events })]).map((c) => c.latestId),
    ['u1'],
  );
});

test('patch: twelve pending steps keep the list at twelve', () => {
  let d = applyBriefPatch(
    emptyBrief('claude:s1'),
    nothing({
      add: { ...nothing().add, nextSteps: Array.from({ length: 12 }, (_, i) => `s${i}`) },
    }),
    { at: 1 },
  ).doc;
  for (let i = 0; i < 3; i++)
    d = applyBriefPatch(
      d,
      nothing({
        resolve: [d.nextSteps.find((x) => !x.done)!.id],
        add: { ...nothing().add, nextSteps: [`new ${i}`] },
      }),
      { at: 2 },
    ).doc;
  assert.equal(d.nextSteps.length, 12);
});

test('a run whose engine changed meanwhile is still counted; a failed attempt is not resent after a restart', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-usage-'));
  const sessions = new Map([['claude:s1', session()]]);
  const { m, c, calls } = manager(temp, sessions);
  m.sync(ON);
  m.observe([...sessions.values()]);
  await c.advance(30_000);
  await flush();
  m.sync({ sessionBrief: { enabled: true, engine: 'claude', claudeModel: 'sonnet' } });
  calls[0].child.close(0, fixture('claude-result.json'));
  await flush();
  assert.equal(m.store.usage().length, 1, 'billed, so recorded');
  assert.equal(m.view('claude:s1').brief, null, 'but not applied');
  // After a restart, the same messages are not sent again on their own.
  const again = manager(temp, sessions);
  again.m.sync(ON);
  again.m.observe([...sessions.values()]);
  await again.c.advance(60_000);
  await flush();
  assert.equal(again.calls.length, 0);
  // A manual refresh still can.
  again.m.refresh('claude:s1');
  await flush();
  assert.equal(again.calls.length, 1);
});

// ── Fourth review ────────────────────────────────────────────────────────────

test('input: instructions, headings and the brief count toward the cap', () => {
  const events = Array.from({ length: 10 }, (_, i) =>
    event(
      `m${i}`,
      i * 1000,
      i % 2 ? 'assistant' : 'user',
      'w'.repeat(791),
      i % 2 ? 'final' : undefined,
    ),
  );
  const input = buildBriefInput({
    events,
    previous: null,
    locale: 'en',
    title: 't'.repeat(300),
  })!;
  const sent = codexEngine.stdin(input.system, input.prompt);
  assert.ok(sent.length <= 6_000 + 900, `sent ${sent.length}`);
  assert.ok(input.truncated);
});

test('a claim another collector holds is tried again; a cursor it left is honoured', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-busy-'));
  const sessions = new Map([['claude:s1', session()]]);
  const { m, c, calls } = manager(temp, sessions);
  m.sync(ON);
  const release = m.store.claim('claude:s1', 60_000)!;
  m.observe([...sessions.values()]);
  await c.advance(30_000);
  await flush();
  assert.equal(calls.length, 0, 'busy');
  release();
  m.observe([...sessions.values()]);
  await c.advance(30_000);
  await flush();
  assert.equal(calls.length, 1, 'tried again once the other is done');
  calls[0].child.close(1, '');
  await flush();
  // Another collector already tried these exact messages: not sent again on its own.
  const other = manager(temp, sessions);
  other.m.sync(ON);
  other.m.observe([...sessions.values()]);
  await other.c.advance(30_000);
  await flush();
  assert.equal(other.calls.length, 0);
});

test('the stamp follows runs any collector on the same data finished', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-rev-'));
  const sessions = new Map([['claude:s1', session()]]);
  const a = manager(temp, sessions);
  const b = manager(temp, sessions);
  a.m.sync(ON);
  b.m.sync(ON);
  const before = a.m.stamp();
  b.m.store.appendUsage({
    at: 1,
    engine: 'claude',
    model: '',
    ok: true,
    inputTokens: 1,
    outputTokens: 1,
    cachedTokens: 0,
    costUsd: null,
  });
  assert.notEqual(a.m.stamp(), before);
});

test('dispatch rechecks the saved settings and the stored hidden state', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-saved-'));
  const sessions = new Map([['claude:s1', session()]]);
  let saved: { sessionBrief: { enabled: boolean; engine: 'claude' | 'codex' } } = ON;
  const { spawn, calls } = fakeSpawn();
  let found!: (v: string) => void;
  const m = new BriefManager({
    dataDir: temp,
    session: (id) => sessions.get(id) ?? null,
    runner: new BriefRunner(spawn, () => ({})),
    findCli: (n) => new Promise((r) => (found = () => r(`/fake/${n}`))),
    prefs: () => saved,
    home: temp,
    env: {},
  });
  m.sync(ON);
  m.observe([...sessions.values()]);
  m.refresh('claude:s1');
  await flush();
  // Switched (or turned off) by another collector while the CLI was looked up.
  saved = { sessionBrief: { enabled: true, engine: 'codex' } };
  found('');
  await flush();
  assert.equal(calls.length, 0, 'not sent to an engine the run was not prepared for');
  saved = ON;
  m.sync(ON);
  m.observe([...sessions.values()]);
  m.refresh('claude:s1');
  await flush();
  sessions.set('claude:s1', session({ hiddenAt: Date.now() + 1000 })); // hidden elsewhere
  found('');
  await flush();
  assert.equal(calls.length, 0);
});

test('stopAll waits for the processes and kills one that ignores SIGTERM', async () => {
  const { spawn, calls } = fakeSpawn();
  const runner = new BriefRunner(spawn, () => ({}));
  void runner.run(codexEngine, '/bin/codex', run, 'P', 60_000);
  const child = calls[0].child;
  child.kill = (signal: string) => {
    child.killed.push(signal);
    if (signal === 'SIGKILL') queueMicrotask(() => child.close(null));
    return true;
  };
  await runner.stopAll(10);
  assert.deepEqual(child.killed, ['SIGTERM', 'SIGKILL']);
});

// ── Fifth review ─────────────────────────────────────────────────────────────

test('codex: a config that routes elsewhere refuses the run before anything is sent', async () => {
  for (const toml of [
    'model_provider = "azure"',
    '[model_providers.local]\nbase_url = "http://localhost:11434/v1"',
    'profile = "work"',
    'openai_base_url = "https://proxy.example"',
  ])
    assert.equal(codexCustomRouting(toml), true, toml);
  for (const toml of [
    '',
    'model = "gpt-5"\n[mcp_servers.x]\ncommand = "x"',
    '# model_provider = "x"',
  ])
    assert.equal(codexCustomRouting(toml), false, toml);
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-route-'));
  await mkdir(path.join(temp, '.codex'));
  await writeFile(path.join(temp, '.codex', 'config.toml'), 'model_provider = "azure"\n');
  const sessions = new Map([['claude:s1', session()]]);
  const { m, calls } = manager(temp, sessions);
  m.sync({ sessionBrief: { enabled: true, engine: 'codex' } });
  m.observe([...sessions.values()]);
  m.refresh('claude:s1');
  await until(() => m.view('claude:s1').error);
  assert.equal(calls.length, 0);
  assert.equal(m.view('claude:s1').error?.message, 'codex-provider');
});

test('a title made from the first request is not sent; Windows Path is found', async () => {
  const sessions = new Map([
    ['claude:s1', session({ title: 'secret first ask', nativeTitle: false })],
  ]);
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-title-'));
  const { m, calls } = manager(temp, sessions);
  m.sync(ON);
  m.observe([...sessions.values()]);
  m.refresh('claude:s1');
  await flush();
  assert.doesNotMatch(calls[0].child.stdin.written, /secret first ask/);
  await writeFile(path.join(temp, 'claude.exe'), '', { mode: 0o755 });
  assert.equal(
    await findCli('claude', { Path: temp }, temp, 'win32', []),
    path.join(temp, 'claude.exe'),
  );
});

test('an empty first answer leaves no brief, so a manual refresh can try again', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-empty-'));
  const sessions = new Map([['claude:s1', session()]]);
  const { m, calls } = manager(temp, sessions);
  m.sync(ON);
  m.observe([...sessions.values()]);
  m.refresh('claude:s1');
  await flush();
  calls[0].child.close(
    0,
    JSON.stringify({ type: 'result', subtype: 'success', structured_output: nothing(), usage: {} }),
  );
  await flush();
  assert.equal(m.view('claude:s1').brief, null);
  m.refresh('claude:s1');
  await flush();
  assert.equal(calls.length, 2);
});

// ── Sixth review ─────────────────────────────────────────────────────────────

test('shell commands and injected blocks in user records are never sent or followed', () => {
  const events = [
    event('u1', 1000, 'user', 'fix the login'),
    event(
      'sh',
      1500,
      'user',
      '<user_shell_command>\n<command>cat .env</command>\n<result>SECRET=1</result>\n</user_shell_command>',
    ),
    event('env', 1600, 'user', '<environment_context>cwd</environment_context>'),
    event('bash', 1700, 'user', '<bash-stdout>secret output</bash-stdout>'),
    event(
      'skill',
      1800,
      'user',
      '<skill>\n<name>x</name>\n<path>/a/SKILL.md</path>\nskill body</skill>',
    ),
  ];
  const input = buildBriefInput({ events, previous: null, locale: 'en' })!;
  assert.equal(input.messages, 1);
  assert.doesNotMatch(input.prompt, /cat \.env|SECRET|cwd|secret output|skill body/);
  assert.equal(input.source.id, 'u1');
});

test('codex routing check: quoted and dotted keys count; an unreadable config is not safe', async () => {
  for (const toml of [
    '"openai_base_url" = "https://proxy.example"',
    "'model_provider' = 'x'",
    'model_providers.local.base_url = "http://localhost"',
    '[ model_providers.local ]',
    'forced_chatgpt_workspace_id = "ws-1"',
    'forced_login_method = "chatgpt"',
  ])
    assert.equal(codexCustomRouting(toml), true, toml);
  assert.equal(codexEngine.preflight !== undefined, true);
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-cfg-'));
  assert.equal(await codexEngine.preflight!({ CODEX_HOME: path.join(temp, 'none') }, temp), null);
  // A directory where the file should be: unreadable, so refused.
  await mkdir(path.join(temp, 'bad', 'config.toml'), { recursive: true });
  assert.equal(
    await codexEngine.preflight!({ CODEX_HOME: path.join(temp, 'bad') }, temp),
    'codex-provider',
  );
});

test('a settings edit merges into the saved settings: an older copy never turns briefs back on', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-merge-'));
  const service = new OfficeService(path.join(temp, 'data'), temp);
  service.store.preferences({ enabledProviders: [] });
  try {
    await service.call('preferences', [
      { sessionBrief: { enabled: true, engine: 'codex', noticeSeen: true } },
    ]);
    // Another window turned it off; this one then changes a display option.
    await service.call('preferences', [{ sessionBrief: { enabled: false } }]);
    await service.call('preferences', [{ sessionBrief: { startCollapsed: true } }]);
    assert.deepEqual(service.store.preferences().sessionBrief, {
      enabled: false,
      engine: 'codex',
      noticeSeen: true,
      startCollapsed: true,
    });
    assert.equal(service.briefs.enabled, false);
  } finally {
    service.stop();
  }
});

test('a superseded collector cannot publish or unlock the next collector’s claim', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'office-brief-owner-'));
  const a = new BriefStore(dir),
    b = new BriefStore(dir);
  const start = Date.now();
  const first = a.claim('codex:s', 100, start)!;
  const next = b.claim('codex:s', 100, start + 1000)!;
  assert.ok(next);
  first.whileOwned(() => assert.fail('stale result'));
  first();
  assert.equal(a.claim('codex:s', 100), null);
  let wrote = false;
  next.whileOwned(() => {
    wrote = true;
  });
  assert.ok(wrote);
  next();
  a.claim('codex:s', 100)!();
});

test(
  'Codex discovery skips an installed binary lacking the requested subcommand',
  { skip: process.platform === 'win32' },
  async () => {
    const { compatibleCodex } = await import('../server/cli-paths.js');
    const temp = await mkdtemp(path.join(os.tmpdir(), 'office-codex-commands-'));
    const bins = ['old', 'new'].map((s) => path.join(temp, s));
    await writeFile(bins[0], '#!/bin/sh\necho --thread\n', { mode: 0o700 });
    await writeFile(bins[1], '#!/bin/sh\necho --thread --message\n', { mode: 0o700 });
    assert.equal(await compatibleCodex('queue', bins), bins[1]);
    assert.equal(await compatibleCodex('exec', bins), null);
  },
);

test('indexed brief usage agrees with the ledger after restarts, concurrent imports and a partial line', async () => {
  const { briefUsageSummary } = await import('../server/brief/usage-index.js');
  const { appendFile, truncate } = await import('node:fs/promises');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'office-usage-index-'));
  const store = new BriefStore(dir),
    now = Date.now();
  const records = [-20, -7, -6, 0].map((days, i) => ({
    at: now + days * 86400000,
    engine: i % 2 ? ('claude' as const) : ('codex' as const),
    model: 'test',
    ok: !!i,
    inputTokens: 20,
    outputTokens: 3,
    cachedTokens: 0,
    costUsd: i % 2 ? null : 0.1,
  }));
  for (const r of records) store.appendUsage(r);
  const expected = aggregateBriefUsage(records, now);
  for (const got of await Promise.all([briefUsageSummary(dir, now), briefUsageSummary(dir, now)]))
    assert.deepEqual(got, expected);
  const file = path.join(dir, 'usage.jsonl');
  await appendFile(file, JSON.stringify(records[0]));
  assert.deepEqual(await briefUsageSummary(dir, now), expected);
  await appendFile(file, '\n');
  assert.deepEqual(
    await briefUsageSummary(dir, now),
    aggregateBriefUsage([...records, records[0]], now),
  );
  await truncate(file);
  store.appendUsage(records[1]);
  assert.deepEqual(await briefUsageSummary(dir, now), aggregateBriefUsage([records[1]], now));
});
