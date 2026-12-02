import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  BRIEF_JSON_SCHEMA,
  aggregateBriefUsage,
  briefFileChips,
  briefFromText,
  briefSettings,
  normalizeBrief,
  type BriefContent,
  type BriefUsageRecord,
  type SessionBrief,
} from '../src/shared/brief.js';
import type { OfficeEvent, Session, SessionOutput } from '../src/shared/types.js';
import { BriefScheduler, type BriefCandidate } from '../server/brief/scheduler.js';
import { buildBriefInput, newMessages } from '../server/brief/input.js';
import { claudeEngine, codexEngine, type BriefEngineAdapter } from '../server/brief/engines.js';
import { BriefRunner, findCli, runnerEnv, type Spawn } from '../server/brief/runner.js';
import { BriefManager, briefCandidates } from '../server/brief/manager.js';
import { internalRunDirs, isInternalRun } from '../server/internal-runs.js';
import { OfficeService } from '../server/service.js';

const fixture = (name: string) =>
  readFileSync(path.join(import.meta.dirname, 'fixtures', 'brief', name), 'utf8');
const BRIEF: BriefContent = {
  goal: '세션 브리핑 패널 베타 추가',
  scope: ['기본 꺼짐', '모든 에이전트'],
  status: '엔진 어댑터 구현 중',
  decisions: ['Claude는 haiku 기본'],
  nextSteps: ['UI 테스트 작성'],
  openQuestions: ['Codex 기본 모델을 정할까요?'],
  files: ['/repo/server/brief/manager.ts'],
  links: ['https://github.com/kys42/agent-branch-office/pull/1'],
};
const event = (id: string, at: number, kind: OfficeEvent['kind'], text: string): OfficeEvent => ({
  id,
  at,
  kind,
  text,
  sourceRef: `ref:${id}`,
});
const session = (over: Partial<Session> = {}): Session =>
  ({
    id: 's1',
    nativeId: 'n1',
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
    events: [event('e1', 1000, 'user', 'do it'), event('e2', 2000, 'assistant', 'done')],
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
      // Let queued runs settle.
      for (let i = 0; i < 10; i++) await Promise.resolve();
    },
  };
}
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};

// ── Scheduler ────────────────────────────────────────────────────────────────

function scheduler(options: Partial<ConstructorParameters<typeof BriefScheduler>[1]> = {}) {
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
    {
      debounceMs: 20_000,
      minIntervalMs: 180_000,
      concurrency: 1,
      recentMs: 6 * 3600_000,
      ...options,
    },
  );
  const cand = (id: string, over: Partial<BriefCandidate> = {}): BriefCandidate => ({
    id,
    settled: true,
    latestId: `${id}-m1`,
    updatedAt: c.now(),
    ...over,
  });
  return { s, c, runs, release, covered, cand };
}

test('scheduler debounces a settled session and cancels when it works again', async () => {
  const { s, c, runs, cand } = scheduler();
  s.observe([cand('a')]);
  assert.equal(c.pending, 1);
  await c.advance(10_000);
  assert.deepEqual(runs, []);
  // Working again before its turn: the timer goes.
  s.observe([cand('a', { settled: false })]);
  assert.equal(c.pending, 0);
  s.observe([cand('a')]);
  await c.advance(19_999);
  assert.deepEqual(runs, []);
  await c.advance(1);
  assert.deepEqual(runs, ['a']);
});

test('scheduler skips sessions with nothing new, no messages, or no recent activity', async () => {
  const { s, c, runs, covered, cand } = scheduler();
  covered.set('a', 'a-m1');
  s.observe([
    cand('a'),
    cand('b', { latestId: null }),
    cand('c', { updatedAt: c.now() - 7 * 3600_000 }),
  ]);
  assert.equal(c.pending, 0);
  await c.advance(60_000);
  assert.deepEqual(runs, []);
});

test('scheduler keeps a minimum interval per session; a manual refresh skips it', async () => {
  const { s, c, runs, release, cand } = scheduler();
  s.observe([cand('a')]);
  await c.advance(20_000);
  release.shift()!();
  await flush();
  // Something new right after: no sooner than 3 minutes after the last run.
  s.observe([cand('a', { latestId: 'a-m2' })]);
  await c.advance(60_000);
  assert.deepEqual(runs, ['a']);
  await c.advance(120_000);
  assert.deepEqual(runs, ['a', 'a']);
  release.shift()!();
  await flush();
  s.request('a');
  assert.deepEqual(runs, ['a', 'a', 'a']);
});

test('scheduler runs at most `concurrency` briefs at once, manual first', async () => {
  const { s, c, runs, release, cand } = scheduler({ concurrency: 1 });
  s.observe([cand('a'), cand('b'), cand('c')]);
  await c.advance(20_000);
  assert.deepEqual(runs, ['a']);
  s.request('c');
  release.shift()!();
  await flush();
  assert.deepEqual(runs, ['a', 'c']);
  release.shift()!();
  await flush();
  assert.deepEqual(runs, ['a', 'c', 'b']);
  const two = scheduler({ concurrency: 2 });
  two.s.observe([two.cand('a'), two.cand('b'), two.cand('c')]);
  await two.c.advance(20_000);
  assert.deepEqual(two.runs, ['a', 'b']);
});

test('scheduler stop clears every timer and queue', async () => {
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

test('input sends the previous brief and only messages after it', () => {
  const events = [
    event('u1', 1000, 'user', 'first ask'),
    event('t1', 1500, 'tool', 'ls -la'),
    event('a1', 2000, 'assistant', 'first answer'),
    event('u2', 3000, 'user', 'second ask'),
    event('a2', 4000, 'assistant', 'second answer'),
  ];
  const first = buildBriefInput({ events, previous: null, locale: 'ko' })!;
  assert.equal(first.source.id, 'a2');
  assert.equal(first.messages, 4);
  assert.match(first.prompt, /Korean/);
  assert.doesNotMatch(first.prompt, /ls -la/, 'tool output is never sent');
  const previous: SessionBrief = {
    sessionId: 's1',
    content: BRIEF,
    updatedAt: 2500,
    sourceEventId: 'a1',
    sourceAt: 2000,
    engine: 'claude',
    model: 'haiku',
  };
  const next = buildBriefInput({ events, previous, locale: 'en' })!;
  assert.equal(next.messages, 2);
  assert.match(next.prompt, /PREVIOUS BRIEF:\n\{"goal"/);
  assert.doesNotMatch(next.prompt, /first ask/);
  assert.match(next.prompt, /second ask[\s\S]*second answer/);
  // The covered message fell out of the window: everything newer than its time.
  assert.deepEqual(
    newMessages(events.slice(3), previous).map((e) => e.id),
    ['u2', 'a2'],
  );
  // Nothing new: no input at all (no run).
  assert.equal(
    buildBriefInput({
      events,
      previous: { ...previous, sourceEventId: 'a2', sourceAt: 4000 },
      locale: 'en',
    }),
    null,
  );
});

test('input keeps the newest messages under the cap and cuts the oldest', () => {
  const events = Array.from({ length: 30 }, (_, i) =>
    event(`m${i}`, i * 1000, i % 2 ? 'assistant' : 'user', `message ${i} ${'x'.repeat(900)}`),
  );
  const input = buildBriefInput({ events, previous: null, locale: 'en', cap: 5000 })!;
  assert.ok(input.truncated);
  assert.ok(input.messages < 30 && input.messages >= 4);
  assert.match(input.prompt, /message 29/);
  assert.doesNotMatch(input.prompt, /message 0 /);
  assert.match(input.prompt, /older ones left out/);
  // One huge message still goes in, cut to the cap.
  const huge = buildBriefInput({
    events: [event('big', 1, 'user', 'y'.repeat(50_000))],
    previous: null,
    locale: 'en',
    cap: 3000,
  })!;
  assert.equal(huge.messages, 1);
  assert.ok(huge.prompt.length < 6000);
});

// ── Schema ───────────────────────────────────────────────────────────────────

test('brief schema validates shape, cuts overlong text and keeps web links only', () => {
  assert.deepEqual(normalizeBrief(BRIEF), BRIEF);
  assert.equal(normalizeBrief({ ...BRIEF, extra: 1 }), null);
  assert.equal(normalizeBrief({ ...BRIEF, scope: 'x' }), null);
  const { goal: _goal, ...missing } = BRIEF;
  assert.equal(normalizeBrief(missing), null);
  assert.equal(normalizeBrief({ ...BRIEF, goal: '', status: ' ' }), null);
  const long = normalizeBrief({
    ...BRIEF,
    goal: 'g'.repeat(1000),
    decisions: Array.from({ length: 30 }, (_, i) => `d${i}`),
    links: ['javascript:alert(1)', 'https://example.com/a', 'file:///etc/passwd'],
    files: ['https://example.com/x', '/a/b.md'],
  })!;
  assert.equal(long.goal.length, 300);
  assert.equal(long.decisions.length, 10);
  assert.deepEqual(long.links, ['https://example.com/a']);
  assert.deepEqual(long.files, ['/a/b.md']);
  assert.deepEqual(briefFromText('```json\n' + JSON.stringify(BRIEF) + '\n```'), BRIEF);
  assert.equal(briefFromText('not json'), null);
  // Every key is required and nothing else allowed (strict structured output on both engines).
  assert.deepEqual([...BRIEF_JSON_SCHEMA.required].sort(), Object.keys(BRIEF).sort());
  assert.equal(BRIEF_JSON_SCHEMA.additionalProperties, false);
});

test('settings default to off, haiku for Claude, CLI default for Codex', () => {
  const d = briefSettings(undefined);
  assert.equal(d.enabled, false);
  assert.equal(d.engine, 'claude');
  assert.equal(d.claudeModel, 'haiku');
  assert.equal(d.codexModel, '');
  assert.equal(d.minIntervalMs, 180_000);
  assert.equal(d.concurrency, 1);
  assert.equal(briefSettings({ enabled: true, engine: 'codex', concurrency: 9 }).concurrency, 2);
});

// ── Engine adapters ──────────────────────────────────────────────────────────

const run = {
  model: 'haiku',
  runnerDir: '/data/brief-runner',
  schemaFile: '/data/brief-runner/s.json',
};
test('claude adapter: print mode, no tools, no saved session, JSON schema', () => {
  const argv = claudeEngine.argv(run);
  assert.equal(argv[0], '-p');
  for (const flag of ['--no-session-persistence', '--safe-mode', '--strict-mcp-config'])
    assert.ok(argv.includes(flag), flag);
  assert.equal(argv[argv.indexOf('--output-format') + 1], 'json');
  assert.equal(argv[argv.indexOf('--tools') + 1], '');
  assert.equal(argv[argv.indexOf('--model') + 1], 'haiku');
  assert.deepEqual(JSON.parse(argv[argv.indexOf('--json-schema') + 1]), BRIEF_JSON_SCHEMA);
  assert.ok(!argv.some((a) => /dangerously|bypass/i.test(a)));
  assert.ok(!claudeEngine.argv({ ...run, model: '' }).includes('--model'));
});
test('claude adapter parses result, structured output, cost and usage', () => {
  const r = claudeEngine.parse(fixture('claude-result.json'));
  assert.deepEqual(r.brief, BRIEF);
  assert.equal(r.error, null);
  assert.deepEqual(r.usage, {
    inputTokens: 1834 + 512 + 12000,
    cachedTokens: 12000,
    outputTokens: 221,
    costUsd: 0.004213,
  });
  // Without structured_output the text result is read.
  const raw = JSON.parse(fixture('claude-result.json'));
  delete raw.structured_output;
  assert.deepEqual(claudeEngine.parse(JSON.stringify(raw)).brief, BRIEF);
  const err = claudeEngine.parse(fixture('claude-error.json'));
  assert.equal(err.brief, null);
  assert.match(err.error!, /max_budget/);
  assert.equal(err.usage.costUsd, 0.51);
  assert.equal(claudeEngine.parse('garbage').error, 'unreadable-output');
});
test('codex adapter: exec --json, ephemeral, read-only, schema file, stdin prompt', () => {
  const argv = codexEngine.argv({ ...run, model: '' });
  assert.equal(argv[0], 'exec');
  for (const flag of ['--json', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config'])
    assert.ok(argv.includes(flag), flag);
  assert.equal(argv[argv.indexOf('--sandbox') + 1], 'read-only');
  // No tools: the shell and code mode are switched off, not just sandboxed.
  for (const feature of ['shell_tool', 'code_mode_host', 'apps', 'plugins'])
    assert.equal(argv[argv.indexOf(feature) - 1], '--disable', feature);
  assert.equal(argv[argv.indexOf('-C') + 1], run.runnerDir);
  assert.equal(argv[argv.indexOf('--output-schema') + 1], run.schemaFile);
  assert.ok(!argv.includes('--model'), 'empty model: the CLI default');
  assert.equal(argv.at(-1), '-');
  assert.ok(!argv.some((a) => /dangerously|bypass/i.test(a)));
  const named = codexEngine.argv({ ...run, model: 'some-model' });
  assert.equal(named[named.indexOf('--model') + 1], 'some-model');
});
test('codex adapter parses the agent message and turn usage (no cost)', () => {
  const r = codexEngine.parse(fixture('codex-exec.jsonl'));
  assert.deepEqual(r.brief, BRIEF);
  assert.deepEqual(r.usage, {
    inputTokens: 5210,
    cachedTokens: 3072,
    outputTokens: 318,
    costUsd: null,
  });
  const failed = codexEngine.parse(fixture('codex-failed.jsonl'));
  assert.equal(failed.brief, null);
  assert.match(failed.error!, /401/);
  assert.equal(codexEngine.parse('').error, 'incomplete');
  // A stream error the turn recovered from does not throw the answer away.
  const lines = fixture('codex-exec.jsonl').trim().split('\n');
  lines.splice(2, 0, JSON.stringify({ type: 'error', message: 'Reconnecting... 1/5' }));
  assert.deepEqual(codexEngine.parse(lines.join('\n')).brief, BRIEF);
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
function fakeSpawn() {
  const calls: {
    command: string;
    args: string[];
    cwd: string;
    env: NodeJS.ProcessEnv;
    child: FakeChild;
  }[] = [];
  const spawn = ((
    command: string,
    args: string[],
    options: { cwd: string; env: NodeJS.ProcessEnv },
  ) => {
    const child = new FakeChild();
    calls.push({ command, args, ...options, child });
    return child;
  }) as unknown as Spawn;
  return { spawn, calls };
}
test('runner feeds the prompt on stdin, runs in the runner dir and parses the output', async () => {
  const { spawn, calls } = fakeSpawn();
  const runner = new BriefRunner(spawn, () => ({}));
  const p = runner.run(claudeEngine, '/bin/claude', run, 'PROMPT', 60_000);
  assert.equal(calls[0].cwd, run.runnerDir);
  assert.equal(calls[0].child.stdin.written, 'PROMPT');
  assert.equal(runner.running, 1);
  calls[0].child.close(0, fixture('claude-result.json'));
  const out = await p;
  assert.deepEqual(out.brief, BRIEF);
  assert.equal(runner.running, 0);
});
test('runner kills a run past its timeout and on stopAll', async () => {
  const { spawn, calls } = fakeSpawn();
  const runner = new BriefRunner(spawn, () => ({}));
  const slow = runner.run(codexEngine, '/bin/codex', run, 'P', 5);
  const out = await slow;
  assert.equal(out.timedOut, true);
  assert.equal(out.error, 'timeout');
  assert.deepEqual(calls[0].child.killed, ['SIGTERM']);
  const held = runner.run(codexEngine, '/bin/codex', run, 'P', 60_000);
  runner.stopAll();
  await held;
  assert.deepEqual(calls[1].child.killed, ['SIGTERM']);
});
test('runner env drops only the nested-session markers', () => {
  const env = runnerEnv({
    CLAUDECODE: '1',
    CLAUDE_CODE_ENTRYPOINT: 'cli',
    CLAUDE_CODE_USE_BEDROCK: '1',
    PATH: '/x',
  });
  assert.deepEqual(env, { CLAUDE_CODE_USE_BEDROCK: '1', PATH: '/x' });
});

// ── Usage aggregation ────────────────────────────────────────────────────────

test('usage totals by today, 7 days, all time and engine; cost only where reported', () => {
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
  assert.ok(Math.abs(u.week.costUsd! - 0.03) < 1e-9);
  assert.equal(u.all.runs, 4);
  assert.equal(u.all.inputTokens, 400);
  assert.equal(u.byEngine.codex.runs, 1);
  assert.equal(u.byEngine.codex.costUsd, null);
  assert.equal(u.byEngine.claude.runs, 3);
  assert.equal(aggregateBriefUsage([], now).all.costUsd, null);
});

// ── Ingestion filter ─────────────────────────────────────────────────────────

test('internal run filter matches the runner folder and below, nothing else', () => {
  const dirs = ['/Users/me/Library/Application Support/Agent Office/brief-runner'];
  assert.ok(isInternalRun('/Users/me/Library/Application Support/Agent Office/brief-runner', dirs));
  assert.ok(
    isInternalRun('/Users/me/Library/Application Support/Agent Office/brief-runner/x', dirs),
  );
  assert.ok(
    isInternalRun('/Users/me/Library/Application Support/Agent Office/brief-runner/', dirs),
  );
  assert.ok(
    !isInternalRun('/Users/me/Library/Application Support/Agent Office/brief-runner2', dirs),
  );
  assert.ok(!isInternalRun('/Users/me/Library/Application Support/Agent Office', dirs));
  assert.ok(!isInternalRun('/repo', dirs));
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
    const now = Date.now();
    const write = (id: string, cwd: string) =>
      writeFile(
        path.join(root, `rollout-${id}.jsonl`),
        [
          {
            type: 'session_meta',
            timestamp: new Date(now).toISOString(),
            payload: { id, cwd, timestamp: new Date(now).toISOString() },
          },
          {
            type: 'response_item',
            timestamp: new Date(now).toISOString(),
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
    const cwds = snapshot.sessions.map((s) => s.cwd);
    assert.deepEqual(cwds, [path.join(temp, 'repo')]);
  } finally {
    service.stop();
  }
});

// ── Manager: off means nothing; on writes, persists and records usage ────────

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
    now: c.now,
    setTimer: c.setTimer,
    clearTimer: c.clearTimer,
  });
  return { m, c, calls, found };
}

test('off: observing offices schedules, spawns and writes nothing', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-off-'));
  const sessions = new Map([['s1', session()]]);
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
  assert.deepEqual(m.view('s1'), { brief: null, running: false, error: null });
  assert.throws(() => m.refresh('s1'));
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
    await service.call('preferences', [{ sessionBrief: { enabled: true, engine: 'claude' } }]);
    assert.equal(
      typeof ((await service.call('snapshot')) as { briefStamp?: string }).briefStamp,
      'string',
    );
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
    await service.call('preferences', [{ sessionBrief: { enabled: false, engine: 'claude' } }]);
    assert.equal('briefStamp' in ((await service.call('snapshot')) as object), false);
  } finally {
    service.stop();
  }
});

test('on: a settled session is briefed once, kept across restarts, usage recorded', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-on-'));
  const sessions = new Map([['s1', session()]]);
  const { m, c, calls } = manager(temp, sessions);
  m.sync({ sessionBrief: { enabled: true, engine: 'claude' } });
  assert.equal(c.pending, 0, 'nothing waits before an office is observed');
  m.observe([...sessions.values()]);
  await c.advance(20_000);
  await flush();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, '/fake/claude');
  assert.equal(calls[0].cwd, path.join(temp, 'brief-runner'));
  assert.match(calls[0].child.stdin.written, /do it[\s\S]*done/);
  assert.equal(m.view('s1').running, true);
  calls[0].child.close(0, fixture('claude-result.json'));
  await flush();
  const view = m.view('s1');
  assert.deepEqual(view.brief?.content, BRIEF);
  assert.equal(view.brief?.sourceEventId, 'e2');
  assert.equal(view.brief?.engine, 'claude');
  assert.equal(view.running, false);
  // Nothing new: no further run.
  m.observe([...sessions.values()]);
  await c.advance(10 * 60_000);
  assert.equal(calls.length, 1);
  // Survives a restart.
  const again = manager(temp, sessions);
  again.m.sync({ sessionBrief: { enabled: true, engine: 'claude' } });
  assert.deepEqual(again.m.view('s1').brief?.content, BRIEF);
  const usage = again.m.usage();
  assert.equal(usage.all.runs, 1);
  assert.equal(usage.all.costUsd, 0.004213);
  m.shutdown();
});

test('on: a failed run keeps the last brief and reports the error; turning off kills it', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-fail-'));
  const sessions = new Map([['s1', session()]]);
  const { m, calls } = manager(temp, sessions);
  m.sync({ sessionBrief: { enabled: true, engine: 'codex' } });
  m.refresh('s1');
  await flush();
  assert.equal(calls[0].command, '/fake/codex');
  calls[0].child.close(1, fixture('codex-failed.jsonl'));
  await flush();
  const view = m.view('s1');
  assert.equal(view.brief, null);
  assert.match(view.error!.message, /401/);
  assert.equal(m.usage().byEngine.codex.failed, 1);
  // Off mid-run: the process is stopped and nothing is kept.
  m.refresh('s1');
  await flush();
  m.sync({ sessionBrief: { enabled: false, engine: 'codex' } });
  assert.deepEqual(calls[1].child.killed, ['SIGTERM']);
  await flush();
  assert.equal(m.usage().all.runs, 1);
});

test('candidates are local, shown, top-level sessions; working ones are not settled', () => {
  const list = briefCandidates([
    session({ id: 'a' }),
    session({ id: 'b', status: 'work' }),
    session({ id: 'c', archived: true }),
    session({ id: 'd', hiddenAt: 1 }),
    session({ id: 'e', parentId: 'a' }),
    session({ id: 'f', remote: {} as Session['remote'] }),
    session({ id: 'g', status: 'call' }),
  ]);
  assert.deepEqual(
    list.map((c) => [c.id, c.settled]),
    [
      ['a', true],
      ['b', false],
      ['g', true],
    ],
  );
});

// ── Review follow-ups ────────────────────────────────────────────────────────

test('scheduler never retries the same messages on its own after a run', async () => {
  const { s, c, runs, release, cand } = scheduler({ minIntervalMs: 60_000 });
  s.observe([cand('a')]);
  await c.advance(20_000);
  release.shift()!(); // ended without a brief (covered unchanged)
  await flush();
  s.observe([cand('a')]);
  await c.advance(30 * 60_000);
  assert.deepEqual(runs, ['a'], 'the same input is not billed again');
  s.observe([cand('a', { latestId: 'a-m2' })]);
  await c.advance(60_000);
  assert.deepEqual(runs, ['a', 'a'], 'new messages try again');
});

test('scheduler: a changed interval drops timers set for the old one', async () => {
  const { s, c, runs, cand } = scheduler();
  s.observe([cand('a')]);
  assert.equal(c.pending, 1);
  s.configure({ minIntervalMs: 30 * 60_000 });
  assert.equal(c.pending, 0);
  s.observe([cand('a')]);
  await c.advance(20_000);
  assert.deepEqual(runs, ['a']);
});

test('candidates leave out helpers, background runs and hidden colleagues, not returned ones', () => {
  const list = briefCandidates([
    session({ id: 'sub', relation: { kind: 'subagent' } as Session['relation'] }),
    session({ id: 'bg', origin: { kind: 'scheduled' } as Session['origin'] }),
    session({ id: 'hid', hiddenAt: Date.now() }),
    session({ id: 'back', hiddenAt: 1, returnedAt: 2 }),
  ]);
  assert.deepEqual(
    list.map((c) => c.id),
    ['back'],
  );
});

test('a run that failed after printing an answer keeps nothing', async () => {
  const lines = fixture('codex-exec.jsonl').trim().split('\n');
  lines.push(JSON.stringify({ type: 'turn.failed', error: { message: 'boom' } }));
  assert.equal(codexEngine.parse(lines.join('\n')).brief, null);
  const { spawn, calls } = fakeSpawn();
  const runner = new BriefRunner(spawn, () => ({}));
  const p = runner.run(claudeEngine, '/bin/claude', run, 'P', 60_000);
  calls[0].child.close(1, fixture('claude-result.json'));
  const out = await p;
  assert.equal(out.brief, null);
  assert.equal(out.error, 'exit-1');
});

test('brief files bind to a recorded output only when it is that file', () => {
  const out = (id: string, path: string) =>
    ({ id, kind: 'file', path, name: path.split('/').at(-1) }) as SessionOutput;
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

test('findCli looks for .exe on Windows and skips the macOS native paths there', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-cli-'));
  await writeFile(path.join(temp, 'claude.exe'), '', { mode: 0o755 });
  assert.equal(
    await findCli('claude', { PATH: temp }, temp, 'win32'),
    path.join(temp, 'claude.exe'),
  );
  assert.equal(await findCli('claude', { PATH: temp }, temp, 'linux'), null);
});

test('turned off while the CLI is looked up: nothing is spawned', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-gen-'));
  const sessions = new Map([['s1', session()]]);
  const { spawn, calls } = fakeSpawn();
  let resolveCli!: (v: string) => void;
  const m = new BriefManager({
    dataDir: temp,
    session: (id) => sessions.get(id) ?? null,
    runner: new BriefRunner(spawn, () => ({})),
    findCli: () => new Promise((r) => (resolveCli = r)),
  });
  m.sync({ sessionBrief: { enabled: true, engine: 'claude' } });
  m.refresh('s1');
  await flush();
  m.sync({ sessionBrief: { enabled: false, engine: 'claude' } });
  m.sync({ sessionBrief: { enabled: true, engine: 'claude' } });
  resolveCli('/fake/claude');
  await flush();
  assert.equal(calls.length, 0);
});

test('two collectors on one data folder never brief the same session at once', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-claim-'));
  const sessions = new Map([['s1', session()]]);
  const a = manager(temp, sessions);
  const b = manager(temp, sessions);
  for (const x of [a, b]) x.m.sync({ sessionBrief: { enabled: true, engine: 'claude' } });
  a.m.refresh('s1');
  b.m.refresh('s1');
  await flush();
  assert.equal(a.calls.length + b.calls.length, 1);
  (a.calls[0] ?? b.calls[0]).child.close(0, fixture('claude-result.json'));
  await flush();
  assert.deepEqual(a.m.view('s1').brief?.content, BRIEF);
});

test('a manual refresh of an archived or helper session sends nothing', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-brief-elig-'));
  const sessions = new Map([
    ['arch', session({ id: 'arch', archived: true })],
    ['sub', session({ id: 'sub', relation: { kind: 'subagent' } as Session['relation'] })],
  ]);
  const { m, calls } = manager(temp, sessions);
  m.sync({ sessionBrief: { enabled: true, engine: 'claude' } });
  m.refresh('arch');
  m.refresh('sub');
  await flush();
  assert.equal(calls.length, 0);
});
