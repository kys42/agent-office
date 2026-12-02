import { test, expect, type Page } from '@playwright/test';
import './korean';
import { demoSnapshot } from '../../src/lib/demo';
import type { Snapshot } from '../../src/shared/types';
import type { BriefView } from '../../src/shared/brief';

/**
 * Session brief beta (#462), headless: a fake desktop bridge serves the office and a fixed brief,
 * so no engine ever runs. Off, the panel is absent and the brief is never asked for.
 */
const FAKE: BriefView = {
  brief: {
    sessionId: '',
    content: {
      goal: '로그인 오류 고치기',
      scope: ['API는 바꾸지 않기'],
      status: '원인을 찾았고 수정 중이에요.',
      decisions: ['토큰 갱신은 서버에서'],
      nextSteps: ['테스트 추가'],
      openQuestions: ['배포는 내일 할까요?'],
      files: ['/repo/src/auth.ts'],
      links: ['https://github.com/example/repo/pull/7'],
    },
    updatedAt: Date.now() - 5 * 60_000,
    sourceEventId: 'e',
    sourceAt: Date.now() - 5 * 60_000,
    engine: 'claude',
    model: 'haiku',
  },
  running: false,
  error: null,
};

async function bridge(page: Page, snapshot: Snapshot) {
  await page.addInitScript(
    ({ s, fake }) => {
      const w = window as any;
      w.fixture = s;
      w.calls = [];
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
        brief: async (id: string) => {
          w.calls.push(['brief', id]);
          return { ...fake, brief: { ...fake.brief, sessionId: id } };
        },
        briefRefresh: async (id: string) => {
          w.calls.push(['briefRefresh', id]);
          return {
            ...fake,
            brief: { ...fake.brief, sessionId: id, updatedAt: Date.now() },
          };
        },
        briefUsage: async () => {
          w.calls.push(['briefUsage']);
          const t = (runs: number, costUsd: number | null) => ({
            runs,
            failed: 0,
            inputTokens: 12000 * runs,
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
    { s: snapshot, fake: FAKE },
  );
}
const calls = (page: Page) => page.evaluate(() => (window as any).calls as unknown[][]);
const saved = (page: Page) => page.evaluate(() => (window as any).saved as any[]);
const openCard = async (page: Page) => {
  await page.goto('/?lang=ko');
  await page.locator('.speech-bubble').first().click();
  const card = page.getByRole('complementary', { name: '동료의 업무 카드' });
  await expect(card).toBeVisible();
  return card;
};

test('off (default): no brief panel and no brief call', async ({ page }) => {
  await bridge(page, demoSnapshot());
  const card = await openCard(page);
  await expect(card.locator('.card-composer')).toBeVisible();
  await expect(page.getByRole('region', { name: '세션 브리핑' })).toHaveCount(0);
  await page.waitForTimeout(300);
  expect(await calls(page)).toEqual([]);
});

test('on: the panel shows the brief beside the chat, folds, and refreshes now', async ({
  page,
}) => {
  const s = demoSnapshot();
  s.preferences = {
    ...s.preferences,
    sessionBrief: { enabled: true, engine: 'claude', noticeSeen: true },
    privacy: false,
  };
  s.briefStamp = '1';
  await bridge(page, s);
  const card = await openCard(page);
  const panel = card.getByRole('region', { name: '세션 브리핑' });
  await expect(panel).toBeVisible();
  await expect(panel.locator('.session-brief-goal')).toHaveText('로그인 오류 고치기');
  await expect(panel.getByText('답을 기다리는 질문')).toBeVisible();
  await expect(panel.getByText('배포는 내일 할까요?')).toBeVisible();
  await expect(panel.getByText('토큰 갱신은 서버에서')).toBeVisible();
  await expect(panel.locator('.output-chip')).toContainText('auth.ts');
  await expect(panel.getByRole('link', { name: 'github.com/example/repo/pull/7' })).toBeVisible();
  await expect(panel.locator('.session-brief-meta')).toHaveText(
    '5분 전 갱신 · Claude Code · haiku',
  );
  // The chat is still there below it.
  await expect(card.locator('.card-composer')).toBeVisible();
  // Folding keeps the goal in the header.
  await panel.getByRole('button', { name: '세션 브리핑 접기' }).click();
  await expect(panel.locator('.session-brief-body')).toHaveCount(0);
  await expect(panel.locator('.session-brief-peek')).toHaveText('로그인 오류 고치기');
  await panel.getByRole('button', { name: '세션 브리핑 펼치기' }).click();
  await panel.getByRole('button', { name: '지금 갱신' }).click();
  await expect(panel.locator('.session-brief-meta')).toHaveText('방금 갱신 · Claude Code · haiku');
  const made = await calls(page);
  expect(made.some((c) => c[0] === 'briefRefresh')).toBe(true);
  expect(made.every((c) => c[0] === 'brief' || c[0] === 'briefRefresh')).toBe(true);
});

test('settings: hidden sections stay out of the panel', async ({ page }) => {
  const s = demoSnapshot();
  s.preferences = {
    ...s.preferences,
    sessionBrief: {
      enabled: true,
      engine: 'claude',
      noticeSeen: true,
      hidden: ['decisions', 'references'],
      startCollapsed: false,
    },
  };
  s.briefStamp = '1';
  await bridge(page, s);
  const card = await openCard(page);
  const panel = card.getByRole('region', { name: '세션 브리핑' });
  await expect(panel.locator('.session-brief-goal')).toBeVisible();
  await expect(panel.getByText('토큰 갱신은 서버에서')).toHaveCount(0);
  await expect(panel.locator('.output-chip')).toHaveCount(0);
  await expect(panel.getByText('테스트 추가')).toBeVisible();
});

test('settings: turning the beta on asks once about sending text, then shows its options', async ({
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
  await expect(section.getByRole('combobox', { name: '요약 엔진' })).toHaveCount(0);
  // Cancel the note: nothing saved.
  await toggle.click();
  const dialog = page.getByRole('dialog', { name: '대화 내용이 이 컴퓨터 밖으로 나가요' });
  await expect(dialog).toContainText('Claude Code 제공자에게');
  await dialog.getByRole('button', { name: '취소' }).click();
  expect(await saved(page)).toEqual([]);
  expect(await calls(page)).toEqual([]);
  await toggle.click();
  // The provider is chosen in the note, before anything is sent.
  await page.getByRole('dialog').getByRole('combobox', { name: '요약 엔진' }).selectOption('codex');
  await expect(page.getByRole('dialog')).toContainText('Codex 제공자에게');
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: '요약 엔진' })
    .selectOption('claude');
  await page.getByRole('dialog').getByRole('button', { name: '켜기' }).click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect((await saved(page)).at(-1)).toEqual({
    sessionBrief: { enabled: true, engine: 'claude', noticeSeen: true },
  });
  // Options and usage appear once it is on.
  await section.getByRole('combobox', { name: '요약 엔진' }).selectOption('codex');
  expect((await saved(page)).at(-1).sessionBrief.engine).toBe('codex');
  await expect(section.getByRole('textbox', { name: '모델' })).toHaveValue('');
  await expect(section.getByText('비워 두면 CLI의 기본 모델을 써요.')).toBeVisible();
  const usage = section.locator('.brief-usage');
  await expect(usage.getByRole('row', { name: /오늘/ })).toContainText('$0.0084');
  await expect(usage.getByRole('row', { name: /^Codex/ })).toContainText('토큰만');
  // Off again: no note this time it is turned on later.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
});
