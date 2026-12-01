import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cardFocusLine,
  cardFocusLogRolls,
  cardFocusRetry,
  cardShowsFirst,
  type CardFocusState,
} from '../src/shared/card-focus.js';

const base = { steal: true, shownActive: false, visible: true, quiet: false };

test('a card only shown inactive is shown like a fresh card when pressed into', () => {
  assert.equal(cardShowsFirst(base), true);
});

test('a card already shown actively, or not asked for the keys, is not shown again', () => {
  assert.equal(cardShowsFirst({ ...base, shownActive: true }), false);
  assert.equal(cardShowsFirst({ ...base, steal: false }), false);
  assert.equal(cardShowsFirst({ ...base, visible: false }), false);
  assert.equal(cardShowsFirst({ ...base, quiet: true }), false);
});

const state: CardFocusState = {
  window: 7,
  origin: 'restored',
  pin: 'pinned',
  shownActive: true,
  visible: true,
  focused: false,
  focusedWindow: null,
  focusable: true,
  pageFocused: true,
  appActive: false,
  activated: true,
  showedFirst: true,
};

test('a focus that left no app window key is tried once more', () => {
  assert.equal(cardFocusRetry(state, true, false), true);
});

test('no retry once the card is key, another app window is, or nobody asked', () => {
  assert.equal(cardFocusRetry({ ...state, focused: true, focusedWindow: 7 }, true, false), false);
  assert.equal(cardFocusRetry({ ...state, focusedWindow: 3 }, true, false), false);
  assert.equal(cardFocusRetry(state, false, false), false);
  assert.equal(cardFocusRetry(state, true, true), false);
  assert.equal(cardFocusRetry({ ...state, visible: false }, true, false), false);
});

test('no retry when the focus took and the person then went to another app', () => {
  assert.equal(cardFocusRetry(state, true, false, true), false);
});

test('a focus log line is one JSON line of window state only', () => {
  const line = cardFocusLine('press', Date.UTC(2026, 11, 1), state);
  assert.ok(line.endsWith('\n'));
  assert.equal(line.trim().split('\n').length, 1);
  const parsed = JSON.parse(line);
  assert.equal(parsed.t, '2026-12-01T00:00:00.000Z');
  assert.equal(parsed.event, 'press');
  assert.equal(parsed.origin, 'restored');
  assert.deepEqual(Object.keys(parsed).sort(), ['t', 'event', ...Object.keys(state)].sort());
});

test('the keys line carries the count and window only', () => {
  const parsed = JSON.parse(cardFocusLine('keys', 0, null, { window: 7, keys: 0 }));
  assert.deepEqual(parsed, { t: '1970-01-01T00:00:00.000Z', event: 'keys', window: 7, keys: 0 });
});

test('the focus log starts again past its size', () => {
  assert.equal(cardFocusLogRolls(10), false);
  assert.equal(cardFocusLogRolls(256 * 1024), true);
  assert.equal(cardFocusLogRolls(5, 5), true);
});
