import { test, expect, type Page } from '@playwright/test';
import { demoSnapshot } from '../../src/lib/demo';
import './korean';

// The built-in terminal's daemon (#458): its status line and banner (Settings › 터미널, the
// terminal manager), the "failed to start" badge and the failure card of a session that ended
// right after it started. The desktop API is stubbed: no daemon, no PTY, no dialog.

interface Options {
  state?: 'current' | 'outdated' | 'disconnected' | 'off';
  waiting?: boolean;
  privacy?: boolean;
}

const health = (now: number, o: Options) => ({
  state: o.state ?? 'outdated',
  reasons: (o.state ?? 'outdated') === 'outdated' ? ['replaced'] : [],
  pid: 99,
  startedAt: now - 32 * 3600_000,
  version: '0.1.0',
  live: 2,
  handover: {
    state: o.waiting ? 'waiting' : 'idle',
    ...(o.waiting && {
      plan: { move: [], wait: [{ id: 'ao-1', name: '버터', why: 'busy' }], lose: [] },
    }),
  },
  mode: 'auto',
});

const rows = (now: number) => [
  {
    id: 'ao-1',
    program: 'claude',
    cwd: '/Users/me/work/app',
    agents: [{ id: 's1', name: '버터', alias: '버터', provider: 'claude' }],
    project: { key: 'repo:app', name: 'app' },
    startedAt: now - 5 * 60_000,
    pid: 4242,
    windowOpen: false,
    attached: 0,
  },
  {
    id: 'ao-9',
    program: 'claude',
    cwd: '/Users/me/Documents/proj',
    agents: [],
    project: { key: '/Users/me/Documents/proj', name: 'proj' },
    startedAt: now - 20_000,
    pid: 4343,
    exit: { code: 1, signal: null, at: now - 19_600 },
    windowOpen: false,
    attached: 0,
    failed: 'folder-access',
  },
];

const failure = {
  session: 'ao-9',
  kind: 'folder-access',
  code: 1,
  signal: null,
  seconds: 0.4,
  folder: 'documents',
  daemonOutdated: true,
  actions: ['daemon-update'],
  lines: [
    "Can't read the current directory (EINTR). Start Claude Code from a different directory.",
  ],
  cwd: '/Users/me/Documents/proj',
  program: 'claude',
};

/** Stubs shared by both pages: the daemon's actions and the failure card's source. */
const daemonStub = `
  w.daemonActs = [];
  w.office.termDaemon = {
    health: async () => structuredClone(w.health),
    act: async (a) => { w.daemonActs.push(a); return a === 'update' ? '터미널 데몬을 업데이트했어요. 세션 1개를 이어 열었어요.' : ''; },
    failure: async () => (w.privacy ? { ...w.failure, lines: [], cwd: '', program: '', hidden: true } : structuredClone(w.failure)),
  };
`;

async function settings(page: Page, o: Options = {}) {
  const s = demoSnapshot();
  s.preferences.locale = 'ko';
  s.preferences.builtinTerminal = true;
  if (o.privacy) s.preferences.privacy = true;
  const now = Date.now();
  await page.addInitScript(
    ({ s, now, h, rows, failure, privacy, stub }) => {
      const w = window as any;
      w.health = h;
      w.failure = failure;
      w.privacy = privacy;
      w.office = {
        snapshot: async () => structuredClone(s),
        subscribe: () => () => {},
        artifacts: async () => [],
        visit: async () => structuredClone(s),
        preferences: async (p: any) => {
          (w.saved ??= []).push(p);
          s.preferences = { ...s.preferences, ...p };
          return structuredClone(s);
        },
        terminalSend: async () => true,
        answerSettings: async () => ({ questions: 'unset', permissions: 'unset' }),
        onDesktopSettings: () => () => {},
        terminals: async () => ({}),
        builtinTerminals: {
          list: async () => ({
            supported: true,
            hidden: privacy,
            daemon: {
              pid: 99,
              startedAt: now - 32 * 3600_000,
              rss: 72 * 1024 * 1024,
              live: 1,
              sessions: 2,
            },
            sessions: structuredClone(rows),
            health: structuredClone(w.health),
          }),
          act: async () => true,
        },
      };
      new Function('w', stub)(w);
    },
    { s, now, h: health(now, o), rows: rows(now), failure, privacy: !!o.privacy, stub: daemonStub },
  );
  await page.goto('/?lang=ko#settings=terminal');
}

test('Settings says an earlier version of the daemon, why, and offers the update', async ({
  page,
}) => {
  await settings(page);
  const row = page.locator('[data-setting="term-daemon"]');
  await expect(row).toBeVisible();
  await expect(row.locator('[data-daemon-state]')).toHaveText('이전 버전');
  await expect(row).toContainText('세션 2개');
  await expect(row).toContainText('v0.1.0');
  await expect(row).toContainText('그 뒤에 앱을 다시 설치함');
  const banner = page.locator(
    '[data-setting="builtin-terminal-list"] [data-daemon-banner="outdated"]',
  );
  await expect(banner).toContainText('터미널 데몬이 이전 버전이에요');
  await banner.getByRole('button', { name: '업데이트' }).click();
  await expect(
    page
      .locator('.term-daemon-banner, .term-daemon-row')
      .getByText('세션 1개를 이어 열었어요')
      .first(),
  ).toBeVisible();
  expect(await page.evaluate(() => (window as any).daemonActs)).toEqual(['update']);
  // The failed row says so.
  await expect(page.locator('[data-term-session="ao-9"] .term-failed-badge')).toContainText(
    '시작 실패 · 폴더 접근 권한 문제',
  );
  await page
    .locator('[data-setting="builtin-terminal-list"]')
    .screenshot({ path: '.local/term-daemon-settings.png' });
});

test('Settings: up to date, restart only; the update mode is a preference', async ({ page }) => {
  await settings(page, { state: 'current' });
  const row = page.locator('[data-setting="term-daemon"]');
  await expect(row.locator('[data-daemon-state]')).toHaveText('버전 일치');
  await expect(row.getByRole('button', { name: '업데이트' })).toHaveCount(0);
  await expect(row.getByRole('button', { name: '다시 시작' })).toBeEnabled();
  await expect(page.locator('[data-daemon-banner]')).toHaveCount(0);
  const mode = page.locator('[data-setting="builtin-terminal-daemon-update"] select');
  await expect(mode).toHaveValue('auto');
  await mode.selectOption('ask');
  await expect
    .poll(() => page.evaluate(() => (window as any).saved?.at(-1)))
    .toEqual({ builtinTerminalDaemonUpdate: 'ask' });
});

test('Settings: waiting for sessions to finish, which the person can stop', async ({ page }) => {
  await settings(page, { waiting: true });
  const row = page.locator('[data-setting="term-daemon"]');
  await expect(row).toContainText('세션 1개가 일을 마치면 알아서 업데이트해요');
  await row.getByRole('button', { name: '기다리지 않기' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).daemonActs)).toEqual(['cancel']);
});

async function manager(page: Page, o: Options = {}) {
  await page.setViewportSize({ width: 900, height: 560 });
  const now = Date.now();
  await page.addInitScript(
    ({ now, h, rows, failure, privacy, stub }) => {
      const w = window as any;
      w.health = h;
      w.failure = failure;
      w.privacy = privacy;
      localStorage.setItem('office:onboarding:v1:live', 'seen');
      w.office = {
        snapshot: async () => ({}),
        subscribe: () => () => {},
        termManager: {
          list: async () => ({
            supported: true,
            hidden: false,
            daemon: { pid: 99, startedAt: now, rss: 1, live: 1, sessions: 2 },
            sessions: structuredClone(rows),
            health: structuredClone(w.health),
          }),
          // The failed one was chosen (its launch's notification opened it here).
          selected: async () => 'ao-9',
          select: async (id: string) => ({
            session: id,
            title: 'claude · proj',
            cwd: '/Users/me/Documents/proj',
          }),
          preview: async () => ({}),
          act: async () => true,
          onSelect: () => () => {},
        },
        term: {
          // Ended: its last screen, and nothing live.
          command: async (c: any) =>
            c.type === 'attach'
              ? {
                  viewId: '0b0e2a7c-3a5e-4c58-9d38-5d4e9a1f2b09',
                  restore: 'Can’t read',
                  cols: 80,
                  rows: 20,
                  exited: true,
                }
              : undefined,
          input: () => {},
          onData: () => () => {},
          onResync: () => () => {},
          onLost: () => () => {},
          onExit: () => () => {},
          window: async () => false,
        },
      };
      new Function('w', stub)(w);
    },
    { now, h: health(now, o), rows: rows(now), failure, privacy: !!o.privacy, stub: daemonStub },
  );
  await page.goto('/#terms');
}

test('the manager shows the banner and explains a session that ended at once', async ({ page }) => {
  await manager(page);
  await expect(page.locator('.term-manager > [data-daemon-banner="outdated"]')).toContainText(
    '터미널 데몬이 이전 버전이에요',
  );
  await expect(page.locator('li[data-term-session="ao-9"] .term-failed-badge')).toHaveText(
    '시작 실패',
  );
  const card = page.locator('.term-failure');
  await expect(card).toBeVisible();
  await expect(card).toContainText('시작하자마자 끝났어요');
  await expect(card).toContainText('폴더 접근 권한 문제');
  await expect(card).toContainText('종료 코드 1');
  await expect(card).toContainText('문서 폴더');
  await expect(card).toContainText('터미널 데몬이 이전 버전 앱이라');
  await expect(card.locator('.term-failure-output')).toContainText(
    "Can't read the current directory (EINTR)",
  );
  await page.screenshot({ path: '.local/term-daemon-failure.png' });
  await card.getByRole('button', { name: '데몬 업데이트' }).click();
  await expect(card).toContainText('세션 1개를 이어 열었어요');
  expect(await page.evaluate(() => (window as any).daemonActs)).toEqual(['update']);
});

test('the failure card shows no screen content while it is hidden', async ({ page }) => {
  await manager(page, { privacy: true, state: 'current' });
  // The daemon is current: no banner.
  await expect(page.locator('[data-daemon-banner]')).toHaveCount(0);
  const card = page.locator('.term-failure');
  await expect(card).toContainText('폴더 접근 권한 문제');
  await expect(card).toContainText('화면 내용을 숨기는 동안에는 보여주지 않아요');
  await expect(card).not.toContainText('EINTR');
});

test('the manager says a daemon that stopped answering, with restart', async ({ page }) => {
  await manager(page, { state: 'disconnected' });
  const banner = page.locator('.term-manager > [data-daemon-banner="disconnected"]');
  await expect(banner).toContainText('터미널 데몬이 답하지 않아요');
  await banner.getByRole('button', { name: '다시 시작' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).daemonActs)).toEqual(['restart']);
});
