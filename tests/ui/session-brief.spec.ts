import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import './korean';
import { demoSnapshot } from '../../src/lib/demo';
import type { Snapshot } from '../../src/shared/types';
import { applyBriefPatch, emptyBrief, type SessionBrief } from '../../src/shared/brief';

/**
 * Session brief beta (#462), headless: a fake desktop bridge serves the office and a fixed
 * structured brief, so no engine ever runs. Off, there is no panel, no button and no call.
 */
const minutesAgo = Date.now() - 5 * 60_000;
const none = { questions: [], nextSteps: [], decisions: [], scope: [], files: [], links: [] };
const BRIEF: SessionBrief = (() => {
  const first = applyBriefPatch(
    emptyBrief('x'),
    {
      goal: '모바일 로그인 버튼이 눌리지 않는 문제 고치기',
      status: 'z-index를 고치고 테스트를 추가했어요. PR을 기다리는 중이에요.',
      add: {
        questions: ['배포는 내일 할까요?'],
        nextSteps: ['테스트 추가', 'PR 올리기'],
        decisions: ['토큰 갱신은 서버에서'],
        scope: ['API는 바꾸지 않기', '모바일만'],
        files: ['/repo/src/auth.ts'],
        links: ['https://github.com/example/repo/pull/7'],
      },
      update: [],
      resolve: [],
      remove: [],
    },
    { at: minutesAgo },
  ).doc;
  const { doc } = applyBriefPatch(
    first,
    { goal: '', status: '', add: none, update: [], resolve: ['n3'], remove: [] },
    { at: minutesAgo },
  );
  return { ...doc, updatedAt: minutesAgo, lastEventId: 'e', engine: 'claude', model: 'haiku' };
})();

async function bridge(page: Page, snapshot: Snapshot, popupSide?: 'left' | 'right') {
  await page.addInitScript(
    ({ s, brief, popupSide }) => {
      const w = window as any;
      w.fixture = s;
      w.calls = [];
      w.saved = [];
      w.listeners = [];
      w.publish = () => {
        w.fixture = { ...w.fixture, version: (w.fixture.version ?? 0) + 1 };
        for (const cb of w.listeners) cb(structuredClone(w.fixture));
      };
      const view = (id: string, updatedAt = brief.updatedAt) => ({
        brief: { ...brief, sessionId: id, updatedAt },
        running: false,
        error: null,
      });
      w.office = {
        ...(popupSide && {
          terminalSend: async () => true,
          send: async () => {
            throw new Error('the draft must not be sent');
          },
          cardState: async () => ({
            pinned: false,
            positionRemembered: false,
            target: { id: s.sessions[0].id },
          }),
          onCardState: (cb: any) => {
            w.publishCard = cb;
            return () => {};
          },
          cardBriefWidth: async (_id: string, width: number) => {
            await w.resizePopup(width);
            w.publishCard({
              pinned: false,
              positionRemembered: false,
              briefLayout: width ? { side: popupSide, width, minCardWidth: 0 } : undefined,
            });
          },
        }),
        snapshot: async () => structuredClone(w.fixture),
        detail: async (id: string) =>
          structuredClone(w.fixture.sessions.find((x: any) => x.id === id)),
        visit: async () => structuredClone(w.fixture),
        artifacts: async () => [],
        notices: async () => structuredClone(w.fixture),
        subscribe: (cb: any) => {
          w.listeners.push(cb);
          return () => {};
        },
        preferences: async (p: any) => {
          w.saved.push(p);
          // Like the store: a brief change merges into the saved settings.
          const sessionBrief = p.sessionBrief
            ? { ...w.fixture.preferences.sessionBrief, ...p.sessionBrief }
            : w.fixture.preferences.sessionBrief;
          w.fixture.preferences = { ...w.fixture.preferences, ...p, sessionBrief };
          w.publish();
          return structuredClone(w.fixture);
        },
        brief: async (id: string) => {
          w.calls.push(['brief', id]);
          return view(id);
        },
        briefRefresh: async (id: string) => {
          w.calls.push(['briefRefresh', id]);
          return view(id, Date.now());
        },
        briefUsage: async () => {
          w.calls.push(['briefUsage']);
          const t = (runs: number, costUsd: number | null) => ({
            runs,
            failed: 0,
            inputTokens: 5000 * runs,
            outputTokens: 300 * runs,
            cachedTokens: 0,
            costUsd,
            uncosted: costUsd === null ? runs : 0,
          });
          return {
            today: t(2, 0.0084),
            week: t(5, 0.021),
            all: t(9, 0.04),
            byEngine: { claude: t(8, 0.04), codex: t(1, null) },
          };
        },
      };
    },
    { s: snapshot, brief: BRIEF, popupSide },
  );
}
const calls = (page: Page) => page.evaluate(() => (window as any).calls as unknown[][]);
const saved = (page: Page) => page.evaluate(() => (window as any).saved as any[]);
const on = (extra: Record<string, unknown> = {}) => {
  const s = demoSnapshot();
  s.preferences = {
    ...s.preferences,
    privacy: false,
    sessionBrief: { enabled: true, engine: 'claude', noticeSeen: true, ...extra },
  };
  s.briefStamp = '1';
  return s;
};
const openCard = async (page: Page) => {
  await page.goto('/?lang=ko');
  await page.locator('.speech-bubble').first().click();
  const card = page.getByRole('complementary', { name: '동료의 업무 카드' });
  await expect(card).toBeVisible();
  return card;
};
const SHOTS = path.resolve('.local/brief-shots');

test('off (default): no brief button, no panel and no brief call', async ({ page }) => {
  await bridge(page, demoSnapshot());
  const card = await openCard(page);
  await expect(card.locator('.card-composer')).toBeVisible();
  await expect(page.getByRole('complementary', { name: '세션 브리핑' })).toHaveCount(0);
  await expect(card.getByRole('button', { name: /세션 브리핑/ })).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(await calls(page)).toEqual([]);
});

test('on: its own side panel beside the card, drawn from the structured brief', async ({
  page,
}) => {
  await bridge(page, on());
  const card = await openCard(page);
  const panel = page.getByRole('complementary', { name: '세션 브리핑' });
  await expect(panel).toBeVisible();
  // Beside the card, not inside it: the chat keeps its full width.
  // (After its slide-in animation.)
  await expect
    .poll(async () => {
      const [p, c] = [(await panel.boundingBox())!, (await card.boundingBox())!];
      return Math.abs(p.x + p.width - c.x);
    })
    .toBeLessThan(2);
  await expect(panel.locator('.brief-goal h3')).toHaveText(
    '모바일 로그인 버튼이 눌리지 않는 문제 고치기',
  );
  await expect(panel.locator('.brief-meta')).toHaveText('5분 전 갱신 · Claude Code · haiku');
  const ask = panel.locator('.brief-card-questions');
  await expect(ask).toHaveClass(/tone-ask/);
  await expect(ask.locator('.brief-count')).toHaveText('1');
  await expect(ask).toContainText('배포는 내일 할까요?');
  const steps = panel.locator('.brief-card-steps');
  await expect(steps.locator('li.is-done')).toContainText('PR 올리기');
  await expect(steps.locator('.brief-count')).toHaveText('1');
  await expect(panel.locator('.brief-chips li')).toHaveText(['API는 바꾸지 않기', '모바일만']);
  await expect(panel.locator('.output-chip')).toContainText('auth.ts');
  await expect(panel.getByRole('link', { name: 'github.com/example/repo/pull/7' })).toBeVisible();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot({ path: path.join(SHOTS, 'brief-wide-light.png') });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: path.join(SHOTS, 'brief-wide-dark.png') });
  await page.emulateMedia({ colorScheme: 'light' });
  // A section folds on its own.
  await steps.getByRole('button', { name: /다음 할 일/ }).click();
  await expect(steps.locator('.brief-checklist')).toHaveCount(0);
  await panel.getByRole('button', { name: '지금 갱신' }).click();
  await expect(panel.locator('.brief-meta')).toHaveText('방금 갱신 · Claude Code · haiku');
  // The width is the person's, remembered.
  const handle = panel.getByRole('separator', { name: '세션 브리핑 너비 조절' });
  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(handle).toHaveAttribute('aria-valuenow', '372');
  // Closed by its own button, opened again by the card header's and by ⌘⇧B.
  await panel.getByRole('button', { name: '세션 브리핑 닫기' }).click();
  await expect(panel).toHaveCount(0);
  await card.getByRole('button', { name: '세션 브리핑 열기' }).click();
  await expect(panel).toBeVisible();
  await page.keyboard.press('ControlOrMeta+Shift+B');
  await expect(panel).toHaveCount(0);
  await page.reload();
  await page.locator('.speech-bubble').first().click();
  await expect(card).toBeVisible();
  await expect(panel).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+Shift+B');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('separator')).toHaveAttribute('aria-valuenow', '372');
  const made = await calls(page);
  expect(made.every((x) => x[0] === 'brief' || x[0] === 'briefRefresh')).toBe(true);
});

test('narrow window: the panel stays beside the floating card', async ({ page }) => {
  await page.setViewportSize({ width: 1060, height: 820 });
  await bridge(page, on());
  await openCard(page);
  const panel = page.getByRole('complementary', { name: '세션 브리핑' });
  await expect(panel).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'brief-narrow-light.png') });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: path.join(SHOTS, 'brief-narrow-dark.png') });
});

test('below 860px: the panel floats over the card instead of disappearing', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 760 });
  await bridge(page, on());
  await page.goto('/?lang=ko');
  await page.locator('.speech-bubble').first().click();
  const panel = page.getByRole('complementary', { name: '세션 브리핑' });
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(800);
  await expect(panel.locator('.brief-goal h3')).toBeVisible();
  // On top, not merely in the page: what is under its middle is the panel itself.
  const onTop = await page.evaluate(
    ([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      return !!hit?.closest('.brief-side');
    },
    [box.x + box.width / 2, box.y + box.height / 2],
  );
  expect(onTop).toBe(true);
  await page.screenshot({ path: path.join(SHOTS, 'brief-phone-light.png') });
});

test('settings: hidden sections stay out of the panel', async ({ page }) => {
  await bridge(page, on({ hidden: ['decisions', 'references'] }));
  await openCard(page);
  const panel = page.getByRole('complementary', { name: '세션 브리핑' });
  await expect(panel.locator('.brief-goal')).toBeVisible();
  await expect(panel.locator('.brief-card-decisions')).toHaveCount(0);
  await expect(panel.locator('.brief-card-refs')).toHaveCount(0);
  await expect(panel.locator('.brief-card-steps')).toBeVisible();
});

test('settings: start folded keeps the panel closed until asked', async ({ page }) => {
  await bridge(page, on({ startCollapsed: true }));
  const card = await openCard(page);
  await expect(page.getByRole('complementary', { name: '세션 브리핑' })).toHaveCount(0);
  await card.getByRole('button', { name: '세션 브리핑 열기' }).click();
  await expect(page.getByRole('complementary', { name: '세션 브리핑' })).toBeVisible();
});

test('settings: turning the beta on asks once (engine first); updates follow events', async ({
  page,
}) => {
  await bridge(page, demoSnapshot());
  await page.goto('/?lang=ko');
  await page.getByRole('button', { name: '연결과 설정', exact: true }).click();
  await page
    .getByRole('tablist', { name: '설정 분류' })
    .getByRole('tab', { name: '기록', exact: true })
    .click();
  const section = page.locator('[data-guide-section="brief"]');
  await expect(section.getByRole('heading', { name: '세션 브리핑 (베타)' })).toBeVisible();
  const toggle = section.getByRole('switch', { name: '세션 브리핑' });
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  const dialog = page.getByRole('dialog', { name: '대화 내용이 이 컴퓨터 밖으로 나가요' });
  await expect(dialog).toContainText('Claude Code 제공자에게');
  await dialog.getByRole('button', { name: '취소' }).click();
  expect(await saved(page)).toEqual([]);
  expect(await calls(page)).toEqual([]);
  await toggle.click();
  await dialog.getByRole('combobox', { name: '요약 엔진' }).selectOption('codex');
  await expect(dialog).toContainText('Codex 제공자에게');
  await dialog.getByRole('combobox', { name: '요약 엔진' }).selectOption('claude');
  await dialog.getByRole('button', { name: '켜기' }).click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect((await saved(page)).at(-1)).toEqual({
    sessionBrief: { enabled: true, engine: 'claude', noticeSeen: true },
  });
  // Events, not a clock: no interval or concurrency to set.
  await expect(section).toContainText('에이전트가 답을 마쳤을 때, 그리고 내가 메시지를 보냈을 때');
  await expect(section.getByRole('combobox')).toHaveCount(1);
  const usage = section.locator('.brief-usage');
  await expect(usage.getByRole('row', { name: /오늘/ })).toContainText('$0.0084');
  await expect(usage.getByRole('row', { name: /오늘/ })).toContainText('회당 입력 5.0k');
  await expect(usage.getByRole('row', { name: /^Codex/ })).toContainText('토큰만');
  await section.screenshot({ path: path.join(SHOTS, 'brief-settings.png') });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
});

for (const side of ['left', 'right'] as const) {
  test(`popup grows a separate brief column on the ${side} and preserves the conversation`, async ({
    page,
  }) => {
    const width = 620;
    const height = 780;
    await page.setViewportSize({ width, height });
    await page.exposeFunction('resizePopup', (extra: number) =>
      page.setViewportSize({ width: width + extra, height }),
    );
    await bridge(page, on(), side);
    await page.goto('/?lang=ko#card');
    const card = page.locator('.dock-card > .inspector');
    const toggle = card.locator('.brief-toggle');
    await expect(toggle).toBeVisible();
    await card.evaluate(async (el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    const before = (await card.boundingBox())!;
    const draft = card.locator('.card-composer textarea');
    await draft.fill('작성 중인 답장');
    await toggle.click();
    const panel = page.locator('.brief-drawer');
    await expect(panel).toBeVisible();
    const after = (await card.boundingBox())!;
    const brief = (await panel.boundingBox())!;
    expect(after.width).toBeCloseTo(before.width, 1);
    expect(after.height).toBeCloseTo(before.height, 1);
    expect(
      Math.abs(side === 'left' ? brief.x + brief.width - after.x : after.x + after.width - brief.x),
    ).toBeLessThan(2);
    await expect(draft).toHaveValue('작성 중인 답장');
    await page.keyboard.press('ControlOrMeta+Shift+B');
    await expect(panel).toHaveCount(0);
    await expect.poll(() => card.boundingBox()).toEqual(before);
    await expect(draft).toHaveValue('작성 중인 답장');
  });
}
