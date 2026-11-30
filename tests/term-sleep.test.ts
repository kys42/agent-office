import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ListResult, SessionStats } from '../desktop/term-host/protocol.js';
import { builtinAction, builtinListing, type TermListDeps } from '../desktop/term-list.js';
import {
  ActivityTracker,
  asleepRow,
  resumableConversation,
  SleepError,
  sleepBlock,
  SleepStore,
  sessionsToSleep,
  TermSleeper,
  type SleepCandidate,
  type SleepConversation,
  type SleepFile,
  type SleptSession,
} from '../desktop/term-sleep.js';
import {
  builtinSleepMinutes,
  groupRows,
  managerRows,
  outputMoved,
  parseBuiltinAction,
  previewTargets,
  rowPreview,
  rowSleepable,
} from '../src/shared/term-list.js';

/** Sleeping idle built-in sessions: the decision, the activity it reads, the record and list. */

const MIN = 60_000;
const NOW = 10_000_000;

const conversation = (over: Partial<SleepConversation> = {}): SleepConversation => ({
  id: 's1',
  provider: 'claude',
  nativeId: '0f8a3c1e-1111-4222-8333-944455556666',
  status: 'ready',
  updatedAt: NOW - 60 * MIN,
  name: '버터',
  ...over,
});

const candidate = (over: Partial<SleepCandidate> = {}): SleepCandidate => ({
  id: 'ao-1',
  live: true,
  program: 'claude',
  attached: 0,
  shown: false,
  lastActivity: NOW - 45 * MIN,
  conversations: [conversation()],
  ...over,
});

const on = { enabled: true, minutes: 30 };

test('an idle, resumable session sleeps once its window has passed; nothing while off', () => {
  assert.deepEqual(sessionsToSleep([candidate()], on, NOW), ['ao-1']);
  assert.deepEqual(sessionsToSleep([candidate()], { enabled: false, minutes: 30 }, NOW), []);
  assert.deepEqual(sessionsToSleep([candidate()], { enabled: true, minutes: 60 }, NOW), []);
  assert.deepEqual(sessionsToSleep([candidate()], { enabled: true, minutes: 0 }, NOW), []);
});

test('never asleep: working or waiting, shown, recently active, ended', () => {
  const block = (c: SleepCandidate) => sleepBlock(c, NOW, 30 * MIN);
  for (const status of ['work', 'think', 'call'])
    assert.equal(block(candidate({ conversations: [conversation({ status })] })), 'busy', status);
  for (const phase of ['working', 'thinking', 'needs-input'])
    assert.equal(block(candidate({ conversations: [conversation({ phase })] })), 'busy', phase);
  assert.equal(
    block(candidate({ conversations: [conversation({ status: 'done', phase: 'responded' })] })),
    null,
  );
  assert.equal(block(candidate({ shown: true })), 'shown');
  assert.equal(block(candidate({ attached: 1 })), 'shown');
  assert.equal(block(candidate({ lastActivity: NOW - 5 * MIN })), 'active', 'pty in or out lately');
  assert.equal(
    block(candidate({ conversations: [conversation({ updatedAt: NOW - 5 * MIN })] })),
    'active',
    'its conversation moved lately',
  );
  assert.equal(block(candidate({ live: false })), 'ended');
});

test('only a session the office can resume sleeps: shells and unknown programs never do', () => {
  const block = (c: Partial<SleepCandidate>) => sleepBlock(candidate(c), NOW, 30 * MIN);
  assert.equal(block({ conversations: [] }), 'unknown', 'no conversation found');
  assert.equal(
    block({ conversations: [conversation(), conversation({ id: 's2' })] }),
    'unknown',
    'two conversations: which one to resume is not known',
  );
  assert.equal(block({ program: 'zsh' }), 'unknown', 'a shell holding an agent');
  assert.equal(
    block({ program: 'openclaw', conversations: [conversation({ provider: 'openclaw' })] }),
    'unknown',
  );
  assert.equal(block({ conversations: [conversation({ nativeId: '../etc' })] }), 'unknown');
  assert.equal(
    block({
      program: 'codex',
      conversations: [conversation({ provider: 'codex', nativeId: 'thr_1' })],
    }),
    null,
  );
  assert.equal(resumableConversation(candidate())?.id, 's1');
});

test('the person’s 지금 재우기 skips the idle wait, never the busy or unknown checks', () => {
  const manual = (c: Partial<SleepCandidate>) => sleepBlock(candidate(c), NOW, 0, true);
  assert.equal(manual({ shown: true, attached: 1, lastActivity: NOW }), null);
  assert.equal(manual({ conversations: [conversation({ status: 'work' })] }), 'busy');
  assert.equal(manual({ program: 'bash' }), 'unknown');
});

test('activity: a session first seen counts as active then; any counter moving is activity', () => {
  const tracker = new ActivityTracker();
  const s = (over: Partial<SessionStats>) =>
    ({ id: 'ao-1', bytesIn: 10, bytesOut: 10, bytesWritten: 0, ...over }) as SessionStats;
  tracker.observe([s({})], 100);
  assert.equal(tracker.last('ao-1'), 100);
  tracker.observe([s({})], 200);
  assert.equal(tracker.last('ao-1'), 100, 'nothing moved');
  tracker.observe([s({ bytesWritten: 3 })], 300);
  assert.equal(tracker.last('ao-1'), 300, 'typed into');
  tracker.observe([s({ bytesWritten: 3, bytesIn: 11 })], 400);
  assert.equal(tracker.last('ao-1'), 400, 'printed');
  tracker.observe([s({ exit: { code: 0, signal: null, at: 1 } })], 500);
  assert.equal(tracker.last('ao-1'), undefined, 'ended: forgotten');
});

const memoryFile = (text: string | null = null): SleepFile & { text: string | null } => {
  const f = {
    text,
    read: () => f.text,
    write: (t: string) => void (f.text = t),
  };
  return f;
};

const record = (over: Partial<SleptSession> = {}): SleptSession => ({
  id: 'ao-1',
  provider: 'claude',
  nativeId: '0f8a3c1e-1111-4222-8333-944455556666',
  cwd: '/work/app',
  program: 'claude',
  startedAt: 1_000,
  at: 5_000,
  officeId: 's1',
  name: '버터',
  alias: '버터',
  project: { key: 'repo:app', name: 'app' },
  ...over,
});

test('asleep sessions are kept in a file and read back; a broken file is an empty list', () => {
  const file = memoryFile();
  const store = new SleepStore(file);
  store.add(record());
  store.add(record({ id: 'ao-2', at: 6_000 }));
  const again = new SleepStore(memoryFile(file.text));
  assert.deepEqual(
    again.list().map((r) => r.id),
    ['ao-1', 'ao-2'],
  );
  assert.equal(again.remove('ao-1'), true);
  assert.equal(again.remove('ao-1'), false);
  assert.deepEqual(new SleepStore(memoryFile('{nope')).list(), []);
  assert.deepEqual(new SleepStore(memoryFile('[{"id":1}]')).list(), [], 'invalid records dropped');
});

test('an asleep row has no process, no memory and no window, and its conversation’s name', () => {
  const row = asleepRow(record());
  assert.equal(row.pid, 0);
  assert.equal(row.rss, undefined);
  assert.equal(row.windowOpen, false);
  assert.deepEqual(row.asleep, { at: 5_000 });
  assert.equal(row.agents[0].alias, '버터');
  assert.deepEqual(row.project, { key: 'repo:app', name: 'app' });
});

const stats = (over: Partial<SessionStats>): SessionStats => ({
  id: 'ao-1',
  pid: 100,
  argv: ['/usr/local/bin/claude', '--resume', 'x'],
  cwd: '/work/app',
  cols: 200,
  rows: 50,
  createdAt: 1_000,
  scrollbackLines: 0,
  approxBytes: 0,
  bytesIn: 0,
  bytesOut: 0,
  bytesWritten: 0,
  droppedBytes: 0,
  attached: 0,
  ...over,
});

const list = (sessions: SessionStats[]): ListResult => ({
  daemon: { pid: 9, protocol: 2, startedAt: 500 },
  sessions,
  total: {
    sessions: sessions.length,
    live: sessions.filter((s) => !s.exit).length,
    clients: 1,
    scrollbackLines: 0,
    approxBytes: 0,
    bytesIn: 0,
    bytesOut: 0,
    rss: 72 * 1024 * 1024,
    heapUsed: 0,
    arrayBuffers: 0,
  },
});

const listDeps = (over: Partial<TermListDeps> = {}): TermListDeps => ({
  supported: true,
  listing: async () =>
    list([
      stats({ id: 'live', pid: 100, createdAt: 1_000 }),
      stats({ id: 'gone', pid: 300, exit: { code: 0, signal: null, at: 3_000 } }),
    ]),
  hidden: () => false,
  windowOpen: () => false,
  agents: async () => new Map(),
  memory: async (pids) => new Map(pids.map((p) => [p, p * 1024])),
  asleep: () => [asleepRow(record({ id: 'nap', at: 4_000 }))],
  sleeping: () => true,
  ...over,
});

test('the list shows asleep sessions between running and ended ones, without memory', async () => {
  const result = await builtinListing(listDeps());
  assert.equal(result.sleep, true);
  assert.deepEqual(
    result.sessions.map((r) => r.id),
    ['live', 'nap', 'gone'],
  );
  const nap = result.sessions[1];
  assert.equal(nap.rss, undefined);
  assert.deepEqual(nap.asleep, { at: 4_000 });
  // The manager: running, asleep, then the latest ended; asleep ones are never previewed.
  assert.deepEqual(
    managerRows(result).map((r) => r.id),
    ['live', 'nap', 'gone'],
  );
  assert.deepEqual(previewTargets(result.sessions, null, false), ['live']);
  assert.equal(outputMoved({ ...nap, output: 1 }, { ...nap, output: 5 }), false);
  // A project with only asleep sessions is not "running".
  assert.equal(groupRows([nap])[0].running, false);
});

test('an asleep record wins over what the daemon still has of its session', async () => {
  const result = await builtinListing(
    listDeps({
      listing: async () =>
        list([
          stats({ id: 'live', pid: 100 }),
          // Still ending (the kill's grace), and the same session kept after it exited.
          stats({ id: 'nap', pid: 200 }),
        ]),
    }),
  );
  assert.deepEqual(
    result.sessions.map((r) => [r.id, !!r.asleep]),
    [
      ['live', false],
      ['nap', true],
    ],
  );
  assert.equal(result.daemon?.live, 1);
  const exited = await builtinListing(
    listDeps({
      listing: async () => list([stats({ id: 'nap', exit: { code: null, signal: 1, at: 9 } })]),
    }),
  );
  assert.deepEqual(
    exited.sessions.map((r) => [r.id, !!r.asleep, !!r.exit]),
    [['nap', true, false]],
  );
});

test('hiding turned on while the daemon was asked masks the asleep-only answer', async () => {
  for (const listing of [async () => null, async () => Promise.reject(new Error('down'))]) {
    let hidden = false;
    const result = await builtinListing(
      listDeps({
        hidden: () => hidden,
        listing: async () => {
          hidden = true;
          return listing();
        },
      }),
    );
    assert.equal(result.hidden, true);
    assert.equal(result.sessions[0].cwd, '');
    assert.deepEqual(result.sessions[0].agents, []);
  }
});

test('asleep sessions stay listed when no daemon runs, and are masked while hidden', async () => {
  const none = await builtinListing(listDeps({ listing: async () => null }));
  assert.equal(none.daemon, null);
  assert.deepEqual(
    none.sessions.map((r) => r.id),
    ['nap'],
  );
  const hidden = await builtinListing(listDeps({ hidden: () => true }));
  const nap = hidden.sessions.find((r) => r.id === 'nap')!;
  assert.equal(nap.cwd, '');
  assert.equal(nap.program, '');
  assert.deepEqual(nap.agents, []);
  assert.equal(nap.project, undefined);
  // A failing daemon still lists them.
  const failed = await builtinListing(
    listDeps({ listing: async () => Promise.reject(new Error('down')) }),
  );
  assert.equal(failed.error, 'down');
  assert.deepEqual(
    failed.sessions.map((r) => r.id),
    ['nap'],
  );
});

test('actions on an asleep row: open wakes it, end forgets it, hide and sleep do nothing', async () => {
  const done: string[] = [];
  const app = {
    show: async (id: string) => done.push(`show:${id}`),
    hide: (id: string) => (done.push(`hide:${id}`), true),
    kill: async (id: string) => (done.push(`kill:${id}`), true),
    sleep: async (id: string) => (done.push(`sleep:${id}`), true),
    wake: async (id: string) => done.push(`wake:${id}`),
    asleep: (id: string) => id === 'nap',
    forget: (id: string) => (done.push(`forget:${id}`), true),
  };
  assert.equal(await builtinAction(app, 'nap', 'open'), true);
  assert.equal(await builtinAction(app, 'nap', 'wake'), true);
  assert.equal(await builtinAction(app, 'nap', 'kill'), true);
  assert.equal(await builtinAction(app, 'nap', 'hide'), false);
  assert.equal(await builtinAction(app, 'nap', 'sleep'), false);
  assert.equal(await builtinAction(app, 'live', 'sleep'), true);
  assert.equal(await builtinAction(app, 'live', 'open'), true);
  assert.deepEqual(done, ['wake:nap', 'wake:nap', 'forget:nap', 'sleep:live', 'show:live']);
  assert.deepEqual(parseBuiltinAction('ao-1', 'sleep'), { session: 'ao-1', action: 'sleep' });
  assert.deepEqual(parseBuiltinAction('ao-1', 'wake'), { session: 'ao-1', action: 'wake' });
});

test('the minutes choice falls back to 30 for anything but 15, 30, 60 or 120', () => {
  assert.equal(builtinSleepMinutes(undefined), 30);
  assert.equal(builtinSleepMinutes(15), 15);
  assert.equal(builtinSleepMinutes(120), 120);
  assert.equal(builtinSleepMinutes(45), 30);
  assert.equal(builtinSleepMinutes('60'), 30);
});

/** A sleeper over a fake daemon list, recording what it ended and resumed. */
function sleeper(over: { sessions?: SessionStats[]; status?: string; enabled?: boolean } = {}) {
  let now = NOW;
  const killed: string[] = [];
  const resumed: SleptSession[] = [];
  let sessions = over.sessions ?? [stats({ id: 'ao-1', createdAt: NOW - 90 * MIN })];
  let shown = new Set<string>();
  const store = new SleepStore(memoryFile());
  const s = new TermSleeper({
    prefs: () => ({ enabled: over.enabled ?? true, minutes: 30 }),
    listing: async () => list(sessions),
    conversationsIn: async (ids) =>
      new Map(
        ids.map(({ id }) => [
          id,
          [conversation({ status: over.status ?? 'ready', updatedAt: NOW - 90 * MIN })],
        ]),
      ),
    shown: (id) => shown.has(id),
    kill: async (id) => {
      killed.push(id);
      sessions = sessions.map((x) =>
        x.id === id ? { ...x, exit: { code: null, signal: 1, at: now } } : x,
      );
      return true;
    },
    resume: async (r) => (resumed.push(r), 'ao-new'),
    store,
    now: () => now,
  });
  return {
    s,
    killed,
    resumed,
    store,
    advance: (ms: number) => void (now += ms),
    show: (ids: string[]) => void (shown = new Set(ids)),
    type: () => void (sessions = sessions.map((x) => ({ ...x, bytesWritten: x.bytesWritten + 1 }))),
  };
}

test('the sleeper waits a whole window after it first sees a session, then puts it to sleep', async () => {
  const t = sleeper();
  assert.deepEqual(await t.s.tick(), [], 'first seen now');
  t.advance(20 * MIN);
  t.type();
  assert.deepEqual(await t.s.tick(), [], 'typed into');
  t.advance(29 * MIN);
  assert.deepEqual(await t.s.tick(), []);
  t.advance(2 * MIN);
  assert.deepEqual(await t.s.tick(), ['ao-1']);
  assert.deepEqual(t.killed, ['ao-1']);
  t.advance(2 * MIN);
  assert.deepEqual(await t.s.tick(), [], 'asleep already');
  const asleep = t.s.asleep();
  assert.equal(asleep.length, 1);
  assert.equal(asleep[0].nativeId, conversation().nativeId);
  assert.equal(asleep[0].cwd, '/work/app');
  assert.equal(asleep[0].officeId, 's1');
});

test('the sleeper leaves busy and shown sessions alone, and does nothing while off', async () => {
  for (const setup of [{ status: 'work' }, { enabled: false }]) {
    const t = sleeper(setup);
    await t.s.tick();
    t.advance(31 * MIN);
    assert.deepEqual(await t.s.tick(), [], JSON.stringify(setup));
    assert.deepEqual(t.killed, []);
  }
  const t = sleeper();
  await t.s.tick();
  t.advance(31 * MIN);
  t.show(['ao-1']);
  assert.deepEqual(await t.s.tick(), []);
});

test('지금 재우기 and 깨우기: asleep now, then resumed once and forgotten', async () => {
  const t = sleeper();
  assert.equal(await t.s.sleep('ao-1'), true);
  assert.equal(t.s.has('ao-1'), true);
  await assert.rejects(
    t.s.sleep('nope'),
    (e: unknown) => e instanceof SleepError && e.code === 'gone',
  );
  assert.equal(await t.s.wake('ao-1'), 'ao-new');
  assert.equal(t.resumed.length, 1);
  assert.equal(t.resumed[0].provider, 'claude');
  assert.equal(t.s.has('ao-1'), false);
  await assert.rejects(
    t.s.wake('ao-1'),
    (e: unknown) => e instanceof SleepError && e.code === 'gone',
  );
});

test('a refused wake keeps the session asleep; a failed end forgets the record', async () => {
  const t = sleeper();
  await t.s.sleep('ao-1');
  const refused = new TermSleeper({
    prefs: () => on,
    listing: async () => null,
    conversationsIn: async () => new Map(),
    shown: () => false,
    kill: async () => false,
    resume: async () => Promise.reject(new Error('runs in tmux')),
    store: t.store,
  });
  await assert.rejects(refused.wake('ao-1'), /runs in tmux/);
  assert.equal(refused.has('ao-1'), true);

  const busy = sleeper({ status: 'call' });
  await assert.rejects(
    busy.s.sleep('ao-1'),
    (e: unknown) => e instanceof SleepError && e.code === 'busy',
  );
  const store = new SleepStore(memoryFile());
  const failing = new TermSleeper({
    prefs: () => on,
    listing: async () => list([stats({ id: 'ao-1' })]),
    conversationsIn: async () => new Map([['ao-1', [conversation()]]]),
    shown: () => false,
    kill: async () => false,
    resume: async () => null,
    store,
  });
  assert.equal(await failing.sleep('ao-1'), false);
  assert.deepEqual(store.list(), []);
});

test('an asleep conversation running again somewhere is forgotten', async () => {
  const t = sleeper();
  await t.s.sleep('ao-1');
  t.s.prune([{ session: 'ao-2', conversation: 'other' }]);
  assert.equal(t.s.has('ao-1'), true);
  // Its own session still ending (the kill's grace) is not "running again".
  t.s.prune([{ session: 'ao-1', conversation: 's1' }]);
  assert.equal(t.s.has('ao-1'), true);
  t.s.prune([{ session: 'ao-2', conversation: 's1' }]);
  assert.equal(t.s.has('ao-1'), false);
});

test('a row offers 지금 재우기 only with one conversation of its own agent', () => {
  const base = asleepRow(record());
  const running = { ...base, asleep: undefined, pid: 7 };
  assert.equal(rowSleepable(running), true);
  assert.equal(rowSleepable(base), false, 'already asleep');
  assert.equal(rowSleepable({ ...running, program: 'zsh' }), false);
  assert.equal(rowSleepable({ ...running, agents: [] }), false);
  assert.equal(
    rowSleepable({ ...running, exit: { code: 0, signal: null, at: 1 } }),
    false,
    'ended',
  );
});

test('two sleeps of one session at once: one ends it, the record stays', async () => {
  const t = sleeper();
  const results = await Promise.all([t.s.sleep('ao-1'), t.s.sleep('ao-1')]);
  assert.deepEqual(results.sort(), [false, true]);
  assert.equal(t.s.has('ao-1'), true);
  assert.deepEqual(t.killed, ['ao-1']);
});

test('an asleep row is never read for its screen; it previews its last message, else nothing', () => {
  const quiet = asleepRow(record());
  const talked = asleepRow(record(), '테스트 다 통과했어요');
  assert.deepEqual(previewTargets([quiet, talked], null, false, 'screen'), []);
  assert.equal(rowPreview(quiet, { lines: ['x'] }, 'screen'), null);
  assert.deepEqual(rowPreview(talked, undefined, 'screen'), {
    kind: 'message',
    text: '테스트 다 통과했어요',
  });
  assert.deepEqual(rowPreview(talked, undefined, 'message')?.kind, 'message');
  assert.equal(rowPreview(talked, undefined, 'off'), null);
});
