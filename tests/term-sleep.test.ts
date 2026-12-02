import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ListResult, SessionStats } from '../desktop/term-host/protocol.js';
import { agentRuns, agentSkips } from '../desktop/launch/agents.js';
import { builtinAction, builtinListing, type TermListDeps } from '../desktop/term-list.js';
import {
  ActivityTracker,
  asleepRow,
  helperCommand,
  processTree,
  resumableConversation,
  SLEEP_GRACE_MS,
  SLEPT_MAX,
  SleepError,
  sleepBlock,
  SleepStore,
  sessionsToSleep,
  TermSleeper,
  type SleepCandidate,
  type SleepConversation,
  type ProcessTree,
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
  command: '/usr/local/bin/claude',
  tree: 'quiet',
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
  assert.equal(block({ command: '/bin/zsh' }), 'unknown', 'a shell holding an agent');
  assert.equal(
    block({ command: '/x/openclaw', conversations: [conversation({ provider: 'openclaw' })] }),
    'unknown',
  );
  assert.equal(block({ conversations: [conversation({ nativeId: '../etc' })] }), 'unknown');
  assert.equal(
    block({
      command: '/opt/homebrew/bin/codex',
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
  assert.equal(manual({ command: '/bin/bash' }), 'unknown');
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
    wake: async (id: string) => void done.push(`wake:${id}`),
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
function sleeper(
  over: {
    sessions?: SessionStats[];
    status?: string;
    enabled?: boolean;
    tree?: ProcessTree;
    /** Runs during each process-tree lookup / conversation lookup (what happens meanwhile). */
    onTrees?: (t: { type: (id: string) => void }) => void;
    onConversations?: (t: {
      disable: () => void;
      minutes: (n: number) => void;
      conversation: (id: string) => void;
      fresh?: boolean;
    }) => void;
    /** Its conversation's latest activity (epoch ms). */
    updatedAt?: number;
    /** Runs as each session is ended (what happens meanwhile to the others). */
    onKill?: (id: string, t: { status: Map<string, string>; type: (id: string) => void }) => void;
  } = {},
) {
  let now = NOW;
  const killed: string[] = [];
  const resumed: SleptSession[] = [];
  let sessions = over.sessions ?? [stats({ id: 'ao-1', createdAt: NOW - 90 * MIN })];
  let shown = new Set<string>();
  const store = new SleepStore(memoryFile());
  const status = new Map<string, string>();
  const typeInto = (id: string) =>
    void (sessions = sessions.map((x) =>
      x.id === id ? { ...x, bytesWritten: x.bytesWritten + 1 } : x,
    ));
  let enabled = over.enabled ?? true;
  let minutes = 30;
  let conversationId: string | null = null;
  const freshLooks: boolean[] = [];
  const s = new TermSleeper({
    prefs: () => ({ enabled, minutes }),
    listing: async () => list(sessions),
    conversationsIn: async (ids, fresh) => {
      freshLooks.push(!!fresh);
      over.onConversations?.({
        disable: () => void (enabled = false),
        minutes: (n) => void (minutes = n),
        conversation: (id) => void (conversationId = id),
        fresh,
      });
      return new Map(
        ids.map(({ id }) => [
          id,
          [
            conversation({
              id: conversationId ?? `c-${id}`,
              status: status.get(id) ?? over.status ?? 'ready',
              updatedAt: over.updatedAt ?? NOW - 90 * MIN,
            }),
          ],
        ]),
      );
    },
    shown: (id) => shown.has(id),
    trees: async (pids) => {
      over.onTrees?.({ type: typeInto });
      return new Map(pids.map((p) => [p, over.tree ?? 'quiet']));
    },
    kill: async (id) => {
      killed.push(id);
      over.onKill?.(id, { status, type: typeInto });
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
    freshLooks,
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
  assert.equal(asleep[0].officeId, 'c-ao-1');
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
    trees: async () => new Map(),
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
    trees: async (pids) => new Map(pids.map((p) => [p, 'quiet' as const])),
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
  t.s.prune([{ session: 'ao-1', conversation: 'c-ao-1' }]);
  assert.equal(t.s.has('ao-1'), true);
  t.s.prune([{ session: 'ao-2', conversation: 'c-ao-1' }]);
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

test('each one is looked at again right before it sleeps: typed into or working meanwhile stays', async () => {
  const two = () => [
    stats({ id: 'ao-1', pid: 101, createdAt: NOW - 90 * MIN }),
    stats({ id: 'ao-2', pid: 102, createdAt: NOW - 90 * MIN }),
  ];
  for (const meanwhile of [
    (t: { type: (id: string) => void }) => t.type('ao-2'),
    (t: { status: Map<string, string> }) => void t.status.set('ao-2', 'call'),
  ]) {
    const t = sleeper({ sessions: two(), onKill: (id, x) => id === 'ao-1' && meanwhile(x) });
    await t.s.tick();
    t.advance(31 * MIN);
    assert.deepEqual(await t.s.tick(), ['ao-1']);
    assert.deepEqual(t.killed, ['ao-1']);
    assert.equal(t.s.has('ao-2'), false);
  }
});

test('other work under the agent, or a tree not read, keeps it awake (manual too)', async () => {
  for (const tree of ['busy', 'unknown'] as const) {
    const t = sleeper({ tree });
    await t.s.tick();
    t.advance(31 * MIN);
    assert.deepEqual(await t.s.tick(), [], tree);
    await assert.rejects(
      t.s.sleep('ao-1'),
      (e: unknown) => e instanceof SleepError && e.code === 'busy',
    );
  }
  assert.equal(sleepBlock(candidate({ tree: 'busy' }), NOW, 30 * MIN), 'busy');
});

test('a conversation whose collection is not running never sleeps', () => {
  assert.equal(
    sleepBlock(candidate({ conversations: [conversation({ stale: true })] }), NOW, 30 * MIN),
    'busy',
  );
});

/** A `ps -axo pid=,ppid=,pgid=,command=` table. */
const ps = (...rows: [number, number, number, string][]) =>
  [[1, 0, 1, '/sbin/launchd'], ...rows].map((r) => r.join(' ')).join('\n');

test('the process tree: MCP servers and caffeinate are the agent’s own, anything else is work', () => {
  const agent: [number, number, number, string] = [
    100,
    1,
    100,
    '/Users/me/.local/bin/claude --resume x',
  ];
  assert.equal(processTree(ps(agent), 100), 'quiet', 'no children');
  assert.equal(
    processTree(
      ps(
        agent,
        [201, 100, 100, 'node /Users/me/.npm/_npx/aside/bin/aside mcp'],
        [202, 100, 100, 'npx -y @modelcontextprotocol/server-filesystem /tmp'],
        [
          203,
          202,
          100,
          'node /Users/me/.npm/_npx/ab12/node_modules/@modelcontextprotocol/server-filesystem/dist/index.js',
        ],
        [204, 100, 100, 'uvx mcp-server-git'],
        [205, 100, 100, 'caffeinate -i -t 300'],
      ),
      100,
    ),
    'quiet',
  );
  assert.equal(
    processTree(
      ps(agent, [301, 100, 100, '/bin/zsh -c npm run dev'], [302, 301, 100, 'node vite']),
      100,
    ),
    'busy',
    'a dev server it started',
  );
  assert.equal(
    processTree(ps(agent, [303, 100, 303, '/bin/zsh -c sleep 600']), 100),
    'busy',
    'a background shell, even in its own group',
  );
  assert.equal(processTree(ps(agent), 999), 'unknown', 'not in the table');
});

test('a worker reparented away but still in the session’s process group keeps it awake', () => {
  const agent: [number, number, number, string] = [100, 1, 100, '/usr/local/bin/claude'];
  assert.equal(processTree(ps(agent, [500, 1, 100, 'node server.js --watch']), 100), 'busy');
  // A helper in the group is still fine; another group's process is not this session's.
  assert.equal(processTree(ps(agent, [501, 1, 100, 'caffeinate -i']), 100), 'quiet');
  assert.equal(processTree(ps(agent, [502, 1, 502, 'node other.js']), 100), 'quiet');
});

test('only the agent’s own implementation is exempt: any other agent process is work', () => {
  // npm's codex wrapper runs the real binary with the very same arguments.
  const wrapper: [number, number, number, string] = [
    400,
    1,
    400,
    'node /opt/homebrew/bin/codex resume thr',
  ];
  const real: [number, number, number, string] = [
    401,
    400,
    400,
    '/opt/homebrew/lib/node_modules/@openai/codex/vendor/aarch64/codex/codex resume thr',
  ];
  assert.equal(processTree(ps(wrapper, real), 400), 'quiet');
  assert.equal(processTree(ps(wrapper, real, [402, 401, 400, 'cargo watch']), 400), 'busy');
  // A child agent doing its own task.
  assert.equal(
    processTree(ps(wrapper, real, [403, 401, 400, '/opt/homebrew/bin/codex exec long-task']), 400),
    'busy',
  );
  const claude: [number, number, number, string] = [
    100,
    1,
    100,
    '/usr/local/bin/claude --resume x',
  ];
  assert.equal(
    processTree(ps(claude, [404, 100, 100, '/usr/local/bin/claude -p review']), 100),
    'busy',
  );
  assert.equal(
    processTree(ps(claude, [405, 100, 100, '/usr/local/bin/codex exec fix']), 100),
    'busy',
  );
});

test('the skip flag is read from options only, never from a first prompt after --', () => {
  assert.equal(agentSkips('claude', ['/x/claude', '--dangerously-skip-permissions']), true);
  assert.equal(
    agentSkips('claude', [
      '/x/claude',
      '--session-id',
      'u',
      '--',
      '--dangerously-skip-permissions',
    ]),
    false,
  );
  assert.equal(agentSkips('claude', ['/x/claude']), false);
});

test('the agent CLI is told by its adapter: versioned installs and .exe too', () => {
  assert.equal(agentRuns('claude', '/Users/me/.local/share/claude/versions/2.1.16'), true);
  assert.equal(agentRuns('claude', 'C:\\Users\\me\\claude.exe'), true);
  assert.equal(agentRuns('claude', '/bin/zsh'), false);
  assert.equal(agentRuns('codex', '/x/codex-aarch64-apple-darwin'), true);
  assert.equal(agentRuns('codex', '/x/claude'), false);
  assert.equal(agentRuns('openclaw', '/x/openclaw'), false);
  assert.equal(
    sleepBlock(
      candidate({ command: '/Users/me/.local/share/claude/versions/2.1.16' }),
      NOW,
      30 * MIN,
    ),
    null,
  );
});

test('the permission mode it ran in is kept for its wake', async () => {
  const t = sleeper({
    sessions: [
      stats({
        id: 'ao-1',
        argv: ['/usr/local/bin/claude', '--dangerously-skip-permissions', '--resume', 'x'],
      }),
    ],
  });
  await t.s.sleep('ao-1');
  assert.equal(t.s.asleep()[0].skipPermissions, true);
  const plain = sleeper();
  await plain.s.sleep('ao-1');
  assert.equal(plain.s.asleep()[0].skipPermissions, false, 'always an explicit answer');
});

test('a record whose session still runs long after it was written is forgotten', async () => {
  const t = sleeper({
    onKill: () => {
      throw new Error('the app quit before the end');
    },
  });
  await assert.rejects(t.s.sleep('ao-1'));
  // Written and kept when the end never came back (as after a crash), then the session is seen.
  t.store.add(record({ id: 'ao-1', at: NOW }));
  t.s.reconcile(['ao-1']);
  assert.equal(t.s.has('ao-1'), true, 'still within the end’s grace');
  t.advance(SLEEP_GRACE_MS + 1);
  t.s.reconcile(['ao-1']);
  assert.equal(t.s.has('ao-1'), false);
});

test('a wake whose start was not seen answers its note to the page', async () => {
  const app = {
    show: async () => undefined,
    hide: () => false,
    kill: async () => false,
    wake: async () => 'may have started',
    asleep: () => true,
  };
  assert.equal(await builtinAction(app, 'nap', 'wake'), 'may have started');
  assert.equal(await builtinAction({ ...app, wake: async () => undefined }, 'nap', 'open'), true);
});

test('a helper is told by what it runs, never by its arguments or folders', () => {
  for (const helper of [
    'caffeinate -i -t 300',
    '/opt/homebrew/bin/mcp-server-git --repository /work',
    'node /Users/me/.npm/_npx/ab12/node_modules/@modelcontextprotocol/server-memory/dist/index.js',
    'npx -y @modelcontextprotocol/server-filesystem /tmp',
    'uvx mcp-server-fetch',
    'node /Users/me/.npm/_npx/9f/node_modules/aside/bin/aside mcp',
    '/usr/local/bin/aside mcp',
    'python3 -m fastmcp run server.py',
    '/x/github-mcp-server stdio',
  ])
    assert.equal(helperCommand(helper), true, helper);
  for (const work of [
    '/bin/sh -c npm run build --prefix /work/mcp-server',
    '/bin/zsh -c mcp',
    'node /work/mcp-tools/scripts/dev.js',
    'npm run dev -- --mcp',
    'node /work/app/node_modules/vite/bin/vite.js --config mcp.config.ts',
    'python3 manage.py runserver',
  ])
    assert.equal(helperCommand(work), false, work);
  // A helper's own children are judged too: work started under an MCP server keeps it awake.
  const table = ps(
    [100, 1, 100, '/usr/local/bin/claude'],
    [201, 100, 100, 'npx -y @modelcontextprotocol/server-filesystem /tmp'],
    [202, 201, 100, '/bin/sh -c npm run build'],
  );
  assert.equal(processTree(table, 100), 'busy');
});

test('the last look before the end: typed into during the tree lookup stays awake', async () => {
  let armed = false;
  const t = sleeper({ onTrees: (x) => armed && x.type('ao-1') });
  await t.s.tick();
  t.advance(31 * MIN);
  armed = true;
  assert.deepEqual(await t.s.tick(), []);
  assert.deepEqual(t.killed, []);
  assert.equal(t.s.has('ao-1'), false);
});

test('the last look before the end: the option turned off during the lookups stays awake', async () => {
  let armed = false;
  let calls = 0;
  const t = sleeper({
    // The first lookup of the tick decides; turned off during the look again right before.
    onConversations: (x) => armed && ++calls === 2 && x.disable(),
  });
  await t.s.tick();
  t.advance(31 * MIN);
  armed = true;
  assert.deepEqual(await t.s.tick(), []);
  assert.deepEqual(t.killed, []);
});

test('지금 재우기: activity during its lookups leaves it awake, with the reason', async () => {
  const t = sleeper({ onTrees: (x) => x.type('ao-1') });
  await assert.rejects(
    t.s.sleep('ao-1'),
    (e: unknown) => e instanceof SleepError && e.code === 'active',
  );
  assert.deepEqual(t.killed, []);
  assert.equal(t.s.has('ao-1'), false);
});

test('the look right before an end locates the conversation anew, and it must be the same one', async () => {
  const t = sleeper({ onConversations: (x) => x.fresh && x.conversation('someone-else') });
  await t.s.tick();
  t.advance(31 * MIN);
  assert.deepEqual(await t.s.tick(), [], 'another conversation runs there now');
  assert.deepEqual(t.killed, []);
  // The decision's lookups may use the cache; the last look never does.
  assert.ok(t.freshLooks.includes(true));
  assert.equal(t.freshLooks[0], false);
  const ok = sleeper();
  await ok.s.tick();
  ok.advance(31 * MIN);
  assert.deepEqual(await ok.s.tick(), ['ao-1']);
});

test('the last look reapplies both quiets to the wait as set now', async () => {
  // Terminal quiet 100 minutes, conversation quiet 50: enough for 30, not for 60.
  let armed = false;
  const t = sleeper({
    updatedAt: NOW + 50 * MIN,
    onConversations: (x) => armed && x.fresh && x.minutes(60),
  });
  await t.s.tick();
  t.advance(100 * MIN);
  armed = true;
  assert.deepEqual(await t.s.tick(), []);
  assert.deepEqual(t.killed, []);
});

test('a handover (#458) records where it showed and ends it; work is refused unless forced', async () => {
  const t = sleeper();
  // Shown in a window: a handover moves it all the same (the window follows it).
  t.show(['ao-1']);
  assert.equal(await t.s.handOver('ao-1', { window: true }), true);
  assert.deepEqual(t.killed, ['ao-1']);
  assert.deepEqual(t.s.asleep()[0].handover, { window: true });
  const busy = sleeper({ status: 'work' });
  await assert.rejects(
    busy.s.handOver('ao-1', {}),
    (e: unknown) => e instanceof SleepError && e.code === 'busy',
  );
  assert.deepEqual(busy.killed, []);
  // Forced (the person agreed to interrupt it): resumed later all the same.
  assert.equal(await busy.s.handOver('ao-1', {}, true), true);
  assert.deepEqual(busy.killed, ['ao-1']);
  assert.deepEqual(busy.s.asleep()[0].handover, {});
  // Activity since it looked: refused, never ended.
  const typing = sleeper({ onTrees: (x) => x.type('ao-1') });
  await assert.rejects(
    typing.s.handOver('ao-1', {}),
    (e: unknown) => e instanceof SleepError && e.code === 'active',
  );
  assert.deepEqual(typing.killed, []);
  // A shell cannot come back: refused even forced.
  const shell = sleeper({ sessions: [stats({ id: 'ao-1', argv: ['/bin/zsh'] })] });
  await assert.rejects(
    shell.s.handOver('ao-1', {}, true),
    (e: unknown) => e instanceof SleepError && e.code === 'unknown',
  );
});

test('a handover looks at the quiet again: input since its plan keeps the session', async () => {
  const t = sleeper();
  // First seen now (the tracker counts that as activity): not quiet for a minute yet.
  await assert.rejects(
    t.s.handOver('ao-1', {}, false, 60_000),
    (e: unknown) => e instanceof SleepError && e.code === 'active',
  );
  t.advance(2 * MIN);
  assert.equal(await t.s.handOver('ao-1', {}, false, 60_000), true);
});

test('a handover ends nothing when its record could not be written', async () => {
  const t = sleeper();
  const failing = new TermSleeper({
    ...(t.s as unknown as { deps: ConstructorParameters<typeof TermSleeper>[0] }).deps,
    store: new SleepStore({
      read: () => null,
      write: () => {
        throw new Error('disk full');
      },
    }),
  });
  await assert.rejects(failing.handOver('ao-1', {}), (e: unknown) => e instanceof SleepError);
  assert.deepEqual(t.killed, []);
});

test('a handover record never pushes an asleep conversation out of the kept list', () => {
  const store = new SleepStore(memoryFile());
  const rec = (i: number, handover?: object): SleptSession => ({
    id: `s${i}`,
    provider: 'claude',
    nativeId: `n${i}`,
    cwd: '/w',
    program: 'claude',
    startedAt: 0,
    at: i,
    officeId: `o${i}`,
    name: 'x',
    ...(handover && { handover }),
  });
  for (let i = 0; i < SLEPT_MAX; i++) store.add(rec(i));
  store.add(rec(1000, {}));
  assert.equal(store.list().length, SLEPT_MAX + 1);
  assert.ok(store.get('s0'), 'the oldest asleep record is kept');
  assert.ok(store.get('s1000'));
});
