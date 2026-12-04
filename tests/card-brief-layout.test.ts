import assert from 'node:assert/strict';
import test from 'node:test';
import { expandCardForBrief, cardWithoutBrief } from '../desktop/card-brief-layout.js';

test('a brief attaches on the free side, preserves the card, and closes back to its original bounds', () => {
  const area = { x: -1440, y: 30, width: 1440, height: 870 };
  for (const [x, side] of [
    [-1330, 'right'],
    [-610, 'left'],
  ] as const) {
    const card = { x, y: 95, width: 600, height: 640 };
    const layout = expandCardForBrief(card, area, 300);
    assert.equal(layout.side, side);
    assert.equal(layout.bounds.x, side === 'left' ? x - 300 : x);
    assert.equal(layout.bounds.width, 900);
    assert.deepEqual(cardWithoutBrief(layout.bounds, layout), card);
    assert.deepEqual(
      cardWithoutBrief({ ...layout.bounds, x: layout.bounds.x + 5, width: 930 }, layout),
      { ...card, x: x + 5, width: 630 },
    );
  }
});

test('a constrained display keeps the window on screen and restores the full card', () => {
  const area = { x: 0, y: 0, width: 800, height: 860 };
  const card = { x: 30, y: 40, width: 740, height: 750 };
  const layout = expandCardForBrief(card, area, 300);
  assert.equal(layout.bounds.x, 0);
  assert.equal(layout.bounds.width, 800);
  assert.deepEqual(cardWithoutBrief(layout.bounds, layout), card);
});

test('crossing the available width during a drag keeps the same side', () => {
  const area = { x: 0, y: 0, width: 1400, height: 850 };
  const base = { x: 450, y: 40, width: 650, height: 700 };
  const first = expandCardForBrief(base, area, 300);
  assert.equal(first.side, 'right');
  const next = expandCardForBrief(base, area, 301, first.side);
  assert.equal(next.side, 'right');
  assert.deepEqual(cardWithoutBrief(next.bounds, next), base);
});
