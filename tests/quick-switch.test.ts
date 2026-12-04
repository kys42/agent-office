import test from 'node:test';
import assert from 'node:assert/strict';
import { demoSnapshot } from '../src/lib/demo.js';
import {
  paletteSessions,
  paletteStep,
  residentsByActivity,
  SWITCH_LIMIT,
} from '../src/shared/palette.js';
import {
  acceleratorFromKeys,
  acceleratorLabel,
  isPaletteKey,
  normalAccelerator,
  parseAccelerator,
  QUICK_SWITCH_DEFAULT,
  quickSwitchBounds,
  quickSwitchSetting,
  quickSwitchWanted,
} from '../src/shared/quick-switch.js';
import type { Session } from '../src/shared/types.js';

const press = (
  code: string,
  mods: Partial<Record<'meta' | 'ctrl' | 'alt' | 'shift', boolean>>,
) => ({
  code,
  metaKey: !!mods.meta,
  ctrlKey: !!mods.ctrl,
  altKey: !!mods.alt,
  shiftKey: !!mods.shift,
});

test('quick switch lists every session newest first; ⌘K keeps its triage order', () => {
  const s = demoSnapshot();
  const sessions = s.sessions.map((x, i) => ({ ...x, updatedAt: 1000 + ((i * 7) % 11) }));
  const recent = paletteSessions(sessions, s.notices ?? [], '', false, 'recent');
  assert.equal(recent.length, Math.min(sessions.length, SWITCH_LIMIT));
  for (let i = 1; i < recent.length; i++)
    assert.ok(recent[i - 1].updatedAt >= recent[i].updatedAt, 'sorted by last activity');
  const office = paletteSessions(sessions, s.notices ?? [], '', false, 'office');
  assert.ok(office.length <= 6);
});

test('quick switch filters with the palette matcher; hidden content searches providers only', () => {
  const base = demoSnapshot().sessions[0];
  const mk = (id: string, title: string, updatedAt: number): Session => ({
    ...base,
    id,
    title,
    alias: '',
    project: 'demo',
    area: undefined,
    remote: undefined,
    updatedAt,
  });
  const sessions = [mk('a', 'Payment bug', 1), mk('b', 'Login page', 3), mk('c', 'payment API', 2)];
  assert.deepEqual(
    paletteSessions(sessions, [], '  PAYMENT ', false, 'recent').map((s) => s.id),
    ['c', 'a'],
  );
  assert.deepEqual(paletteSessions(sessions, [], 'payment', true, 'recent'), []);
});

test('↑/↓ stop at either end of the list', () => {
  assert.equal(paletteStep(0, -1, 5), 0);
  assert.equal(paletteStep(0, 1, 5), 1);
  assert.equal(paletteStep(4, 1, 5), 4);
  assert.equal(paletteStep(3, 1, 0), 0);
});

test('shortcut strings parse, normalize and reject what would steal typing', () => {
  assert.equal(normalAccelerator(QUICK_SWITCH_DEFAULT), 'Alt+CommandOrControl+K');
  assert.equal(normalAccelerator('cmd+option+k'), 'Alt+Command+K');
  assert.equal(normalAccelerator('Shift+Ctrl+space'), 'Control+Shift+Space');
  assert.equal(normalAccelerator('CmdOrCtrl+F12'), 'CommandOrControl+F12');
  for (const bad of [
    'K',
    'Shift+K',
    'Alt+',
    '+K',
    'Alt+Alt+K',
    'Hyper+K',
    'Alt+KK',
    'Cmd+CmdOrCtrl+K',
    'constructor+K',
    'toString+Alt+K',
    '',
  ])
    assert.equal(parseAccelerator(bad), null, bad);
});

test('the setting falls back to the default keys and is on unless turned off', () => {
  assert.deepEqual(quickSwitchSetting(undefined), { enabled: true, keys: QUICK_SWITCH_DEFAULT });
  assert.deepEqual(quickSwitchSetting({ quickSwitch: false, quickSwitchKeys: 'Shift+K' }), {
    enabled: false,
    keys: QUICK_SWITCH_DEFAULT,
  });
  assert.equal(quickSwitchSetting({ quickSwitchKeys: 'ctrl+alt+j' }).keys, 'Control+Alt+J');
  assert.equal(quickSwitchWanted({ enabled: true, keys: QUICK_SWITCH_DEFAULT }, true), true);
  assert.equal(quickSwitchWanted({ enabled: true, keys: QUICK_SWITCH_DEFAULT }, false), false);
  assert.equal(quickSwitchWanted({ enabled: false, keys: QUICK_SWITCH_DEFAULT }, true), false);
});

test('recording reads physical keys (Korean input on) and writes ⌘ as CommandOrControl', () => {
  assert.equal(
    acceleratorFromKeys(press('KeyK', { meta: true, alt: true }), true),
    QUICK_SWITCH_DEFAULT,
  );
  assert.equal(
    acceleratorFromKeys(press('KeyK', { ctrl: true, alt: true }), false),
    QUICK_SWITCH_DEFAULT,
  );
  assert.equal(
    acceleratorFromKeys(press('Space', { ctrl: true, alt: true }), true),
    'Control+Alt+Space',
  );
  assert.equal(
    acceleratorFromKeys(press('Digit1', { meta: true, shift: true }), true),
    'Shift+CommandOrControl+1',
  );
  // Modifiers only, Shift only, or nothing: still recording.
  assert.equal(acceleratorFromKeys(press('MetaLeft', { meta: true }), true), null);
  assert.equal(acceleratorFromKeys(press('KeyK', { shift: true }), true), null);
  assert.equal(acceleratorFromKeys(press('KeyK', {}), true), null);
});

test('labels read as each system writes them', () => {
  assert.equal(acceleratorLabel(QUICK_SWITCH_DEFAULT, true), '⌥⌘K');
  assert.equal(acceleratorLabel(QUICK_SWITCH_DEFAULT, false), 'Ctrl+Alt+K');
  assert.equal(acceleratorLabel('Control+Alt+Shift+Space', true), '⌃⌥⇧Space');
});

test('plain ⌘K (Ctrl+K) in a dock or card opens the switch; composition never does', () => {
  assert.equal(isPaletteKey(press('KeyK', { meta: true }), true), true);
  assert.equal(isPaletteKey(press('KeyK', { ctrl: true }), false), true);
  assert.equal(isPaletteKey(press('KeyK', { ctrl: true }), true), false);
  assert.equal(isPaletteKey(press('KeyK', { meta: true, alt: true }), true), false);
  assert.equal(isPaletteKey({ ...press('KeyK', { meta: true }), isComposing: true }, true), false);
});

test('the window opens centred across the display under the pointer, within its work area', () => {
  assert.deepEqual(quickSwitchBounds({ x: 0, y: 25, width: 1440, height: 875 }), {
    x: 400,
    y: 25 + Math.round((875 - 460) * 0.3),
    width: 640,
    height: 460,
  });
  const small = quickSwitchBounds({ x: -800, y: 0, width: 500, height: 400 });
  assert.deepEqual(small, { x: -800, y: 0, width: 500, height: 400 });
});

test('a colleague is dated by the latest of the runs it stands for', () => {
  const base = demoSnapshot().sessions[0];
  const lead = {
    ...base,
    id: 'lead',
    updatedAt: 10,
    resident: { sessionIds: ['lead', 'old', 'new'] },
  } as Session;
  const solo = { ...base, id: 'solo', updatedAt: 20, resident: undefined } as Session;
  const runs = [
    lead,
    solo,
    { ...base, id: 'old', updatedAt: 5 },
    { ...base, id: 'new', updatedAt: 30 },
  ] as Session[];
  const dated = residentsByActivity([lead, solo], runs);
  assert.deepEqual(
    dated.map((s) => [s.id, s.updatedAt]),
    [
      ['lead', 30],
      ['solo', 20],
    ],
  );
  assert.equal(dated[1], solo, 'unchanged colleagues are passed through');
  assert.deepEqual(
    paletteSessions(dated, [], '', false, 'recent').map((s) => s.id),
    ['lead', 'solo'],
  );
});
