import { test, expect, type Page } from '@playwright/test';
import './korean';
import { demoSnapshot } from '../../src/lib/demo';
import type { Preferences, Snapshot } from '../../src/shared/types';
import { ACCENT_PALETTES } from '../../src/shared/accent';

// The chrome's accent colour: one saved choice, every window (big office, popup card, dock HUD,
// windows without a snapshot through the boot cache). Blue stays the look from before.

const rgb = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
};

/** One colleague who was asked something (the person's accent bubble) and answered. */
function office(prefs: Partial<Preferences> = {}): Snapshot {
  const snapshot = demoSnapshot();
  const template = snapshot.sessions[0];
  const now = Date.now();
  snapshot.sessions = [
    {
      ...template,
      id: 'run-0',
      nativeId: 'run-0',
      alias: '동료 0',
      title: '업무 0',
      project: 'team-a',
      cwd: '/tmp/team-a',
      workspace: undefined,
      area: undefined,
      branch: 'main',
      officeSeat: 0,
      status: 'idle',
      updatedAt: now,
      events: [
        {
          ...template.events[0],
          id: 'asked-0',
          kind: 'user' as const,
          text: '로그인 화면 여백을 다듬어 줘.',
          at: now - 120_000,
        },
        {
          ...template.events[0],
          id: 'said-0',
          kind: 'assistant' as const,
          text: '여백을 8px로 맞췄어요. 바뀐 화면은 스크린샷으로 남겼어요.',
          phase: 'final' as const,
          at: now - 60_000,
        },
      ],
      activity: undefined,
      actor: undefined,
      origin: undefined,
      relation: undefined,
      parentId: null,
    },
  ];
  snapshot.notices = [];
  snapshot.preferences = {
    ...snapshot.preferences,
    privacy: false,
    readOnOpen: false,
    locale: 'ko',
    ...prefs,
  };
  return snapshot;
}

/** The desktop bridge: saves preferences like the service and pushes them to this window. */
async function bridge(page: Page, snapshot: Snapshot, card?: string) {
  await page.addInitScript(
    ({ s, card }) => {
      const w = window as any;
      w.fixture = s;
      w.saved = [];
      w.listeners = [];
      w.publish = () => {
        w.fixture = { ...w.fixture, version: (w.fixture.version ?? 0) + 1 };
        for (const cb of w.listeners) cb(structuredClone(w.fixture));
      };
      w.office = {
        snapshot: async () => structuredClone(w.fixture),
        detail: async (id: string) =>
          structuredClone(w.fixture.sessions.find((x: any) => x.id === id)),
        visit: async () => structuredClone(w.fixture),
        artifacts: async () => [],
        terminals: async () => ({}),
        subscribe: (cb: any) => {
          w.listeners.push(cb);
          return () => {};
        },
        preferences: async (p: any) => {
          w.saved.push(p);
          w.fixture.preferences = { ...w.fixture.preferences, ...p };
          w.publish();
          return structuredClone(w.fixture);
        },
        notices: async () => structuredClone(w.fixture),
        window: async () => {},
        settings: { open: async () => {}, onOpen: () => () => {} },
        dock: async () => {},
        onDock: () => () => {},
        ...(card
          ? {
              card: async () => {},
              cardState: async () => ({ pinned: false, positionRemembered: false }),
              onCardState: () => () => {},
              onCard: (cb: any) => {
                setTimeout(() => cb({ id: card }), 50);
                return () => {};
              },
            }
          : { card: async () => {} }),
      };
    },
    { s: snapshot, card },
  );
}
const setPref = (page: Page, patch: Partial<Preferences>) =>
  page.evaluate((patch) => {
    const w = window as any;
    w.fixture.preferences = { ...w.fixture.preferences, ...patch };
    w.publish();
  }, patch);
const accentVar = (page: Page, selector = 'body') =>
  page
    .locator(selector)
    .first()
    .evaluate((e) => getComputedStyle(e).getPropertyValue('--accent').trim());

test('the settings page picks an accent with swatches and a live preview bubble', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await bridge(page, office());
  await page.goto('/?lang=ko');
  await page.getByRole('button', { name: '연결과 설정', exact: true }).click();
  await page
    .getByRole('tablist', { name: '설정 분류' })
    .getByRole('tab', { name: '모습', exact: true })
    .click();
  const section = page.locator('[data-guide-section="accent"]');
  await expect(section.getByRole('heading', { name: '강조 색' })).toBeVisible();
  const swatches = section.getByRole('radiogroup', { name: '테마 색' }).getByRole('radio');
  await expect(swatches).toHaveCount(6);
  await expect(section.getByRole('radio', { name: '파랑(기본)' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  expect(await page.evaluate(() => document.documentElement.dataset.accent)).toBeUndefined();
  await section.screenshot({ path: '.local/accent/settings-blue.png' });

  await section.getByRole('radio', { name: '초록' }).click();
  await expect(section.getByRole('radio', { name: '초록' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'green');
  await expect(section.locator('.accent-preview-bubble')).toHaveCSS(
    'background-color',
    rgb(ACCENT_PALETTES.green.light.accent),
  );
  await expect(section.locator('.accent-preview-bubble')).toHaveCSS('color', 'rgb(255, 255, 255)');
  expect(await page.evaluate(() => (window as any).saved)).toEqual([{ accentColor: 'green' }]);
  await section.screenshot({ path: '.local/accent/settings-green.png' });
});

for (const scheme of ['light', 'dark'] as const) {
  test(`the popup card's own bubble follows the accent (${scheme})`, async ({ browser }) => {
    const context = await browser.newContext({
      colorScheme: scheme,
      viewport: { width: 440, height: 700 },
    });
    const page = await context.newPage();
    await bridge(page, office(), 'run-0');
    await page.goto('/?lang=ko#card');
    const card = page.getByRole('complementary', { name: '동료의 업무 카드' });
    const mine = card.locator('.message-user .message-bubble').last();
    await expect(mine).toBeVisible();
    const blue = ACCENT_PALETTES.blue[scheme];
    await expect(mine).toHaveCSS('background-color', rgb(blue.accent));
    await card.screenshot({ path: `.local/accent/card-${scheme}-blue.png` });
    for (const id of ['green', 'purple'] as const) {
      await setPref(page, { accentColor: id });
      const tone = ACCENT_PALETTES[id][scheme];
      await expect(mine).toHaveCSS('background-color', rgb(tone.accent));
      await expect(card.locator('.message-user .message-text').last()).toHaveCSS(
        'color',
        rgb(tone.ink),
      );
      await card.screenshot({ path: `.local/accent/card-${scheme}-${id}.png` });
    }
    await setPref(page, { accentColor: 'blue' });
    await expect(mine).toHaveCSS('background-color', rgb(blue.accent));
    await context.close();
  });
}

test('the dock HUD (dark in every appearance) takes the dark tone', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 720 });
  await bridge(page, office({ accentColor: 'orange' }));
  await page.goto('/?lang=ko#mini=row');
  await expect(page.locator('body.dock-mode')).toHaveCount(1);
  await expect.poll(() => accentVar(page)).toBe(ACCENT_PALETTES.orange.dark.accent);
});

test('a window without a snapshot follows the choice through the boot cache, live', async ({
  context,
}) => {
  const office1 = await context.newPage();
  await bridge(office1, office({ accentColor: 'teal' }));
  await office1.goto('/?lang=ko');
  await expect(office1.locator('html')).toHaveAttribute('data-accent', 'teal');
  // The terminal manager has no office snapshot; it boots from the cache…
  const terms = await context.newPage();
  await terms.goto('/?lang=ko#terms');
  await expect(terms.locator('html')).toHaveAttribute('data-accent', 'teal');
  // …and follows when another window saves a new choice.
  await setPref(office1, { accentColor: 'pink' });
  await expect(terms.locator('html')).toHaveAttribute('data-accent', 'pink');
  await setPref(office1, { accentColor: 'blue' });
  await expect(terms.locator('html')).not.toHaveAttribute('data-accent', /.*/);
});

test('the demo applies its own choice without touching the boot cache', async ({ page }) => {
  await page.goto('/?demo&lang=ko');
  await expect(page.locator('.desk-station').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.accent)).toBeUndefined();
  expect(await page.evaluate(() => localStorage.getItem('office:accent:v1'))).toBeNull();
});

test('the big office: the card bubble and primary chrome take the accent', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await bridge(page, office({ accentColor: 'green' }));
  await page.goto('/?lang=ko');
  await page.locator('.office-pet[data-session-id="run-0"]').click();
  const card = page.getByRole('complementary', { name: '동료의 업무 카드' });
  const mine = card.locator('.message-user .message-bubble').last();
  await expect(mine).toHaveCSS('background-color', rgb(ACCENT_PALETTES.green.light.accent));
  // Let the card's slide-in settle before the picture.
  await page.waitForTimeout(800);
  await page.screenshot({ path: '.local/accent/office-green.png' });
});
