import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, utimes, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { OfficeService } from '../server/service.js';
import { parseRecords } from '../server/adapters/normalize.js';
import type { Snapshot } from '../src/shared/types.js';

test('Newest activity wins when two rollout files describe the same session', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-duplicate-'));
  const root = path.join(temp, 'sessions');
  await mkdir(root);
  const id = '01a102c7-f8f8-71a0-82a0-aaaa4defdf64';
  const now = Date.now();
  const service = new OfficeService(path.join(temp, 'data'), temp);
  service.roots.codex = root;
  service.store.preferences({ enabledProviders: ['codex'] });
  try {
    for (const [label, at] of [
      ['new', now],
      ['old', now - 3600_000],
    ] as const) {
      const file = path.join(root, `rollout-${label}-${id}.jsonl`);
      await writeFile(
        file,
        [
          { type: 'session_meta', timestamp: new Date(at).toISOString(), payload: { id } },
          {
            type: 'response_item',
            timestamp: new Date(at).toISOString(),
            payload: { type: 'function_call', name: 'exec', call_id: label },
          },
        ]
          .map((x) => JSON.stringify(x))
          .join('\n') + '\n',
      );
      await utimes(file, at / 1000, at / 1000);
    }
    const snapshot = await service.refresh();
    assert.equal(snapshot.sessions.length, 1);
    assert.equal(snapshot.sessions[0].updatedAt, now);
    assert.equal(snapshot.sessions[0].status, 'work');
    assert.match(snapshot.sessions[0].sourcePath, /rollout-new-/);
  } finally {
    service.stop();
    await rm(temp, { recursive: true, force: true });
  }
});

test('Stopping the collector ends polling without touching the closed store', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-stop-'));
  const service = new OfficeService(path.join(temp, 'data'), temp);
  const missing = path.join(temp, 'missing');
  service.roots = { claude: missing, codex: missing, openclaw: missing, antigravity: missing };
  const refresh = t.mock.method(service, 'refresh');
  try {
    service.start();
    await service.pending;
    // Stopped while a polling pass is under way: it ends without emitting from the closed
    // store, nothing is rescheduled and no rejection escapes the timer.
    t.mock.timers.tick(5000);
    assert.equal(refresh.mock.callCount(), 2);
    const inflight = service.pending!;
    service.stop();
    await assert.rejects(inflight);
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(5000);
    t.mock.timers.tick(5000);
    assert.equal(refresh.mock.callCount(), 2);
    await assert.rejects(service.refresh());
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test('Reordering desks is one validated call and one snapshot', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-reorder-'));
  const service = new OfficeService(path.join(temp, 'data'), temp);
  try {
    const sessions = ['a', 'b'].map((id) =>
      parseRecords([{ type: 'session_meta', payload: { id, cwd: '/test/project' } }], {
        provider: 'codex',
        sourcePath: `/test/${id}.jsonl`,
        mtime: Date.now(),
      }),
    );
    service.store.upsert(sessions, 'codex');
    const seats = (snapshot: Snapshot) =>
      [...snapshot.sessions].sort((x, y) => x.officeSeat! - y.officeSeat!).map((s) => s.id);
    const first = seats((await service.call('snapshot', [])) as Snapshot);
    let emitted = 0;
    service.on('snapshot', () => emitted++);
    const snapshot = (await service.call('reorderSeats', [[...first].reverse()])) as Snapshot;
    assert.deepEqual(seats(snapshot), [...first].reverse());
    assert.equal(emitted, 1);
    for (const args of [['a'], [[1]], [Array.from({ length: 501 }, () => first[0])]])
      await assert.rejects(service.call('reorderSeats', args));
    assert.equal(emitted, 1, 'a refused request emits nothing');
  } finally {
    service.stop();
    await rm(temp, { recursive: true, force: true });
  }
});
test('Pinning a persona is one validated call and one snapshot; identities are read-only', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-pin-'));
  const service = new OfficeService(path.join(temp, 'data'), temp);
  try {
    const sessions = ['a', 'b', 'c'].map((id) =>
      parseRecords([{ type: 'session_meta', payload: { id, cwd: '/test/project' } }], {
        provider: 'codex',
        sourcePath: `/test/${id}.jsonl`,
        mtime: Date.now(),
      }),
    );
    service.store.upsert(sessions, 'codex');
    const ids = sessions.map((s) => s.id);
    let emitted = 0;
    service.on('snapshot', () => emitted++);
    const snapshot = (await service.call('pin', [ids, true])) as Snapshot;
    assert.equal(emitted, 1, 'one snapshot for the whole persona');
    assert.ok(snapshot.sessions.every((s) => s.pinned));
    for (const args of [
      [ids, 'yes'],
      ['a', true],
      [Array.from({ length: 501 }, (_, i) => `codex:${i}`), true],
      [['x'.repeat(401)], true],
    ])
      await assert.rejects(service.call('pin', args));
    await assert.rejects(service.call('pin', [[ids[0], 'codex:missing'], false]));
    assert.ok(service.store.get(ids[0]).pinned, 'all or nothing');
    assert.equal(emitted, 1, 'a refused request emits nothing');

    const found = (await service.call('identities', [[ids[0], 'codex:missing']])) as unknown[];
    assert.deepEqual(found, [
      { id: ids[0], provider: 'codex', nativeId: 'a', sourcePath: '/test/a.jsonl' },
    ]);
    for (const args of [[ids[0]], [[1]], [Array.from({ length: 501 }, () => ids[0])]])
      await assert.rejects(service.call('identities', args));
    assert.equal(emitted, 1);
  } finally {
    service.stop();
    await rm(temp, { recursive: true, force: true });
  }
});

test('The view preferences of #228 save, round-trip, and refuse out-of-range values', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-view-prefs-'));
  const service = new OfficeService(path.join(temp, 'data'), temp);
  try {
    // Absent before anyone chose: the defaults stay implicit (viewPrefs fills them in).
    const before = service.store.preferences();
    assert.equal(before.tinyNames, undefined);
    assert.equal(before.helperStackAt, undefined);
    const patch = {
      tinyNames: false,
      tinyFinalDot: false,
      dockPill: 'hover',
      dockPillResetAt: 1_700_000_000_000,
      panelWidthsResetAt: 1_700_000_000_001,
      readOnOpen: false,
      readDwellSeconds: 1.5,
      helperDesks: false,
      helperStackAt: 2,
      helperRetainMinutes: 120,
    };
    const saved = (await service.call('preferences', [patch])) as Snapshot;
    for (const [key, value] of Object.entries(patch))
      assert.equal(saved.preferences[key as keyof typeof patch], value, key);
    for (const bad of [
      { dockPill: 'sometimes' },
      { helperStackAt: 1 },
      { helperStackAt: 9 },
      { helperRetainMinutes: 1 },
      { readDwellSeconds: -1 },
      { readDwellSeconds: 11 },
      { tinyNames: 'no' },
      { dockPillResetAt: -5 },
    ])
      await assert.rejects(service.call('preferences', [bad]), JSON.stringify(bad));
  } finally {
    service.stop();
    await rm(temp, { recursive: true, force: true });
  }
});

test('Screen choices (#324) save mode by mode, merge deeply, and refuse unknown values', async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'office-views-'));
  const service = new OfficeService(path.join(temp, 'data'), temp);
  try {
    assert.equal(service.store.preferences().views, undefined);
    const call = async (views: unknown) =>
      ((await service.call('preferences', [{ views }])) as Snapshot).preferences.views;
    assert.deepEqual(await call({ pet: { tally: false, tallyGroups: ['attention'] } }), {
      pet: { tally: false, tallyGroups: ['attention'] },
    });
    // Another key of the same mode, then another mode: nothing chosen before is lost.
    await call({ pet: { name: 'always' } });
    assert.deepEqual(await call({ office: { branch: false }, tiny: { effects: false } }), {
      pet: { tally: false, tallyGroups: ['attention'], name: 'always' },
      office: { branch: false },
      tiny: { effects: false },
    });
    // The row's and tiny's numbers pill: saved beside the screen's other choices.
    await call({ dock: { tally: false } });
    assert.deepEqual(await call({ tiny: { tally: false } }), {
      pet: { tally: false, tallyGroups: ['attention'], name: 'always' },
      office: { branch: false },
      tiny: { effects: false, tally: false },
      dock: { tally: false },
    });
    // The big office's way back to the dock: saved beside its desk choices.
    assert.deepEqual((await call({ office: { returnButton: false } }))?.office, {
      branch: false,
      returnButton: false,
    });
    // A patch without views leaves them as they are.
    await service.call('preferences', [{ tinyNames: false }]);
    assert.deepEqual(service.store.preferences().views?.office, {
      branch: false,
      returnButton: false,
    });
    for (const bad of [
      { pet: { tallyGroups: ['resting'] } },
      { pet: { tallyGroups: ['attention', 'results', 'working', 'standby', 'attention'] } },
      { pet: { name: 'sometimes' } },
      { pet: { petting: 'yes' } },
      { pet: { size: 2 } },
      { dock: { hideRead: 1 } },
      { dock: { tally: 'on' } },
      { dock: { terminalButton: 'on' } },
      { tiny: { terminalButton: false } },
      { dock: { tallyGroups: ['working'] } },
      { tiny: { tally: 1 } },
      { tiny: { branch: false } },
      { office: { hideRead: false } },
      { office: { returnButton: 'on' } },
      { dock: { returnButton: false } },
      { card: { tally: true } },
    ])
      await assert.rejects(service.call('preferences', [{ views: bad }]), JSON.stringify(bad));
    assert.deepEqual(service.store.preferences().views?.pet?.name, 'always');
  } finally {
    service.stop();
    await rm(temp, { recursive: true, force: true });
  }
});
