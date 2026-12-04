import { test, expect, type Page } from '@playwright/test';
import { demoSnapshot } from '../../src/lib/demo';
import { sessionName } from '../../src/shared/office';
import type { Snapshot } from '../../src/shared/types';
import './korean';

/** The quick switch window (`#switch`) with a desktop bridge that records what it asks for. */
async function open(page: Page, snapshot: Snapshot) {
  await page.addInitScript((s) => {
    const w = window as any;
    w.fixture = s;
    w.calls = [];
    w.office = {
      snapshot: async () => structuredClone(w.fixture),
      detail: async (id: string) =>
        structuredClone(w.fixture.sessions.find((x: any) => x.id === id)),
      visit: async () => structuredClone(w.fixture),
      artifacts: async () => [],
      search: async () => [],
      subscribe: () => () => {},
      notices: async () => structuredClone(w.fixture),
      quickSwitch: {
        open: async () => void w.calls.push(['open']),
        close: async () => void w.calls.push(['close']),
        select: async (id: string) => void w.calls.push(['select', id]),
        status: async () => ({
          enabled: true,
          keys: 'Alt+CommandOrControl+K',
          registered: true,
          failed: false,
        }),
        onOpen: (cb: () => void) => {
          w.reopen = cb;
          return () => {};
        },
      },
    };
  }, snapshot);
  await page.goto('/#switch');
}

/** Distinct last-activity times, newest not first in the list as given. */
function fixture() {
  const s = demoSnapshot();
  const now = Date.now();
  s.sessions = s.sessions.map((x, i) => ({
    ...x,
    updatedAt: now - ((i * 5) % s.sessions.length) * 60_000,
  }));
  return s;
}
const calls = (page: Page) => page.evaluate(() => (window as any).calls as unknown[][]);

test('Quick switch lists sessions by last activity, the newest chosen, and opens one with ↓ Enter', async ({
  page,
}) => {
  const s = fixture();
  await open(page, s);
  const dialog = page.getByRole('dialog', { name: '빠른 세션 전환' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('group', { name: '최근 세션' })).toBeVisible();
  const ordered = [...s.sessions].sort((a, b) => b.updatedAt - a.updatedAt);
  const options = dialog.getByRole('option');
  await expect(options.first()).toContainText(sessionName(ordered[0]));
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
  await expect(options.nth(1)).toContainText(sessionName(ordered[1]));
  // Typing goes straight to the search box; no app actions in this window.
  await expect(dialog.getByRole('combobox')).toBeFocused();
  await expect(dialog.getByRole('group', { name: '이동 · 설정' })).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect.poll(() => calls(page)).toEqual([['close'], ['select', ordered[1].id]]);
});

test('Quick switch filters as ⌘K does and closes on Esc', async ({ page }) => {
  const s = fixture();
  await open(page, s);
  const target = s.sessions[3];
  const name = sessionName(target);
  // The search box has the keys as the window opens; the words go there.
  const box = page.getByRole('combobox');
  await expect(box).toBeFocused();
  await box.fill(name);
  const options = page.getByRole('option');
  await expect(options.first()).toContainText(name);
  await page.keyboard.press('Escape');
  await expect.poll(() => calls(page)).toEqual([['close']]);
});

test('Quick switch ignores Enter while Korean is still composing, and starts over on each open', async ({
  page,
}) => {
  const s = fixture();
  await open(page, s);
  const box = page.getByRole('combobox');
  // A query with a match chosen: only the composition keeps Enter from opening it.
  await box.fill(sessionName(s.sessions[2]));
  await expect(page.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
  await box.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true });
  await page.waitForTimeout(150);
  expect(await calls(page)).toEqual([]);
  // The window is reused: the next open has an empty search with the first session chosen.
  await page.evaluate(() => (window as any).reopen());
  await expect(page.getByRole('combobox')).toHaveValue('');
  await expect(page.getByRole('option').first()).toHaveAttribute('aria-selected', 'true');
});
