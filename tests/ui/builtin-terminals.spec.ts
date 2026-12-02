import { test, expect, type Page } from '@playwright/test';
import { demoSnapshot } from '../../src/lib/demo';

// Settings › 내장 터미널: the sessions the built-in terminal keeps running in the background, as
// main lists them, with 열기 · 숨기기 · 종료. The desktop API is stubbed: no daemon, no window.

interface Options {
  enabled?: boolean;
  /** No daemon runs. */
  off?: boolean;
  window?: boolean;
  privacy?: boolean;
  /** Sleeping idle sessions on, with one asleep session (ao-5). */
  sleep?: boolean;
}

async function setup(page: Page, options: Options = {}) {
  const s = demoSnapshot();
  s.preferences.locale = 'ko';
  s.preferences.builtinTerminal = options.enabled !== false;
  if (options.window !== undefined) s.preferences.builtinTerminalWindow = options.window;
  if (options.privacy) s.preferences.privacy = true;
  if (options.sleep) s.preferences.builtinTerminalSleep = true;
  const now = Date.now();
  await page.addInitScript(
    ({ s, off, now, sleep }) => {
      const w = window as any;
      w.acts = [];
      w.lists = 0;
      w.rows = [
        {
          id: 'ao-1',
          program: 'claude',
          cwd: '/Users/me/work/app',
          agents: [{ id: 's1', name: '버터', alias: '버터', provider: 'claude' }],
          project: { key: 'repo:app', name: 'app' },
          startedAt: now - 5 * 60_000,
          pid: 4242,
          rss: 214 * 1024 * 1024,
          windowOpen: true,
          attached: 1,
        },
        {
          id: 'ao-2',
          program: 'codex',
          cwd: '/Users/me/work/b',
          agents: [],
          project: { key: '/Users/me/work/b', name: 'b' },
          startedAt: now - 2 * 3600_000,
          pid: 4343,
          rss: 80 * 1024 * 1024,
          windowOpen: false,
          attached: 0,
        },
        {
          id: 'ao-3',
          program: 'claude',
          cwd: '/Users/me/work/c',
          agents: [],
          project: { key: '/Users/me/work/c', name: 'c' },
          startedAt: now - 3600_000,
          pid: 4444,
          exit: { code: 0, signal: null, at: now - 60_000 },
          windowOpen: false,
          attached: 0,
        },
        // A second Claude in the same project: its session title tells it apart.
        {
          id: 'ao-4',
          program: 'claude',
          cwd: '/Users/me/work/app',
          agents: [{ id: 's4', name: '테스트 정리', title: '테스트 정리', provider: 'claude' }],
          project: { key: 'repo:app', name: 'app' },
          startedAt: now - 10 * 60_000,
          pid: 4545,
          windowOpen: false,
          attached: 0,
        },
      ];
      if (sleep)
        w.rows.push({
          id: 'ao-5',
          program: 'claude',
          cwd: '/Users/me/work/app',
          agents: [{ id: 's5', name: '자는 코코', alias: '자는 코코', provider: 'claude' }],
          project: { key: 'repo:app', name: 'app' },
          startedAt: now - 5 * 3600_000,
          pid: 0,
          windowOpen: false,
          attached: 0,
          asleep: { at: now - 3600_000 },
        });
      w.office = {
        snapshot: async () => structuredClone(s),
        subscribe: () => () => {},
        artifacts: async () => [],
        visit: async () => structuredClone(s),
        detail: async (id: string) => structuredClone(s.sessions.find((x: any) => x.id === id)),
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
          list: async () => {
            w.lists++;
            // No daemon: only asleep sessions are still listed.
            if (off)
              return {
                supported: true,
                daemon: null,
                sessions: structuredClone(w.rows.filter((r: any) => r.asleep)),
                hidden: false,
              };
            const live = w.rows.filter((r: any) => !r.exit && !r.asleep).length;
            return {
              supported: true,
              hidden: false,
              daemon: {
                pid: 99,
                startedAt: now - 3 * 3600_000,
                rss: 72 * 1024 * 1024,
                live,
                sessions: w.rows.length,
              },
              sessions: structuredClone(w.rows),
            };
          },
          act: async (session: string, action: string) => {
            w.acts.push(`${action}:${session}`);
            const row = w.rows.find((r: any) => r.id === session);
            if (action === 'hide') row.windowOpen = false;
            if (action === 'open') row.windowOpen = true;
            // The confirmation in main: ended.
            if (action === 'kill' && row.asleep) w.rows = w.rows.filter((r: any) => r !== row);
            else if (action === 'kill') row.exit = { code: null, signal: 1, at: Date.now() };
            // Main resumes its conversation in a new session.
            if (action === 'wake') {
              delete row.asleep;
              Object.assign(row, { id: 'ao-6', pid: 4646, windowOpen: true, attached: 1 });
            }
            if (action === 'sleep') Object.assign(row, { asleep: { at: Date.now() }, pid: 0 });
            return true;
          },
        },
      };
    },
    { s, off: !!options.off, now, sleep: !!options.sleep },
  );
  await page.goto('/?lang=ko#settings=terminal');
}

const list = (page: Page) => page.locator('[data-setting="builtin-terminal-list"]');
const row = (page: Page, id: string) => list(page).locator(`[data-term-session="${id}"]`);

test('Settings lists the built-in terminals running in the background, with their facts', async ({
  page,
}) => {
  await setup(page);
  await expect(list(page).getByText('실행 중인 내장 터미널')).toBeVisible();
  await expect(list(page)).toContainText('3개 실행 중 · 터미널 호스트 72 MB');
  // Under project headings, the most recently active first; ended ones last.
  await expect(list(page).locator('.builtin-terms-group-head')).toHaveText(['app2', 'b1', 'c1']);
  expect(
    await list(page)
      .locator('[data-term-session]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-term-session'))),
  ).toEqual(['ao-1', 'ao-4', 'ao-2', 'ao-3']);
  await expect(row(page, 'ao-4').locator('b')).toContainText('테스트 정리');
  const butter = row(page, 'ao-1');
  await expect(butter).toContainText('버터');
  await expect(butter).toContainText('claude');
  await expect(butter).toContainText('~/work/app');
  await expect(butter).toContainText('창 열림');
  await expect(butter).toContainText('5분 전 시작');
  await expect(butter).toContainText('메모리 214 MB');
  await expect(butter).toContainText('PID 4242');
  const codex = row(page, 'ao-2');
  await expect(codex).toContainText('codex');
  await expect(codex).toContainText('뒤에서 실행 중');
  await expect(codex).toContainText('연결된 대화 없음');
  // Only a session with an open window can be hidden; an ended one can't be opened or ended.
  await expect(codex.getByRole('button', { name: '숨기기' })).toBeDisabled();
  const ended = row(page, 'ao-3');
  await expect(ended).toContainText('끝남 (코드 0)');
  // Ended: nothing to open or end; 이어서 다시 열기 (no conversation known here) and 닫기.
  await expect(ended.getByRole('button', { name: '열기', exact: true })).toHaveCount(0);
  await expect(ended.getByRole('button', { name: '종료' })).toHaveCount(0);
  await expect(ended.getByRole('button', { name: '이어서 다시 열기' })).toBeDisabled();
  await expect(ended.getByRole('button', { name: '닫기' })).toBeEnabled();
  await list(page).screenshot({ path: '.local/builtin-terminal-list.png' });
});

test('숨기기 closes the window only, 열기 brings it back and 종료 goes through main', async ({
  page,
}) => {
  await setup(page);
  const butter = row(page, 'ao-1');
  await butter.getByRole('button', { name: '숨기기' }).click();
  await expect(butter).toContainText('뒤에서 실행 중');
  await expect(butter.getByRole('button', { name: '숨기기' })).toBeDisabled();
  await butter.getByRole('button', { name: '열기' }).click();
  await expect(butter).toContainText('창 열림');
  await row(page, 'ao-2').getByRole('button', { name: '종료' }).click();
  await expect(row(page, 'ao-2')).toContainText('끝남');
  expect(await page.evaluate(() => (window as any).acts)).toEqual([
    'hide:ao-1',
    'open:ao-1',
    'kill:ao-2',
  ]);
  await expect(list(page)).toContainText('2개 실행 중');
});

test('the list refreshes by itself while shown', async ({ page }) => {
  await setup(page);
  await expect(row(page, 'ao-1')).toBeVisible();
  const before = await page.evaluate(() => (window as any).lists);
  await page.evaluate(() => {
    (window as any).rows[0].windowOpen = false;
  });
  await expect(row(page, 'ao-1')).toContainText('뒤에서 실행 중', { timeout: 8000 });
  expect(await page.evaluate(() => (window as any).lists)).toBeGreaterThan(before);
});

test('a new session opens its window by default; off, it starts hidden', async ({ page }) => {
  await setup(page);
  const toggle = page
    .locator('[data-setting="builtin-terminal-window"]')
    .getByRole('switch', { name: '시작할 때 터미널 창 열기' });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  expect(await page.evaluate(() => (window as any).saved)).toContainEqual({
    builtinTerminalWindow: false,
  });
});

test('the terminal manager preview is a display setting: the latest message by default', async ({
  page,
}) => {
  await setup(page);
  const select = page
    .locator('[data-setting="builtin-terminal-preview"]')
    .getByRole('combobox', { name: '관리 창 미리보기' });
  await expect(select).toHaveValue('message');
  await select.selectOption('screen');
  await expect(select).toHaveValue('screen');
  await select.selectOption('off');
  const saved = await page.evaluate(() => (window as any).saved);
  expect(saved).toContainEqual({ builtinTerminalPreview: 'screen' });
  expect(saved).toContainEqual({ builtinTerminalPreview: 'off' });
});

test('with no daemon the list says it is off; with the setting off too, nothing shows', async ({
  page,
}) => {
  await setup(page, { off: true });
  await expect(list(page)).toContainText('내장 터미널이 꺼져 있어요');
  await expect(list(page).locator('[data-term-session]')).toHaveCount(0);
});

test('the setting off with nothing running hides the list and the window switch', async ({
  page,
}) => {
  await setup(page, { enabled: false, off: true });
  await expect(page.locator('[data-setting="builtin-terminal"]')).toBeVisible();
  await expect(list(page)).toHaveCount(0);
  await expect(page.locator('[data-setting="builtin-terminal-window"]')).toHaveCount(0);
});

test('the setting off still lists sessions that keep running', async ({ page }) => {
  await setup(page, { enabled: false });
  await expect(row(page, 'ao-1')).toContainText('버터');
});

test('hidden screen content masks names and folders even in an answer that still has them', async ({
  page,
}) => {
  // The stub answers unredacted, as a list loaded before hiding was turned on would.
  await setup(page, { privacy: true });
  const butter = row(page, 'ao-1');
  await expect(butter).toContainText('PID 4242');
  await expect(butter).not.toContainText('버터');
  await expect(butter).not.toContainText('~/work/app');
  await expect(butter).not.toContainText('claude');
  await expect(butter).toContainText('ao-1');
  await expect(list(page).locator('.builtin-terms-group-head')).toHaveCount(0);
  await expect(list(page)).not.toContainText('테스트 정리');
});

test('Settings › 터미널 holds the built-in terminal; sleeping idle sessions saves its minutes', async ({
  page,
}) => {
  await setup(page);
  const tabs = page.getByRole('tablist', { name: '설정 분류' });
  await expect(tabs.getByRole('tab', { name: '터미널', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  const section = page.locator('[data-guide-section="builtin"]');
  await expect(section.getByRole('heading', { name: '내장 터미널' })).toBeVisible();
  for (const setting of [
    'builtin-terminal',
    'builtin-terminal-window',
    'builtin-terminal-open-in',
    'builtin-terminal-preview',
    'term-font-size',
    'term-theme',
    'builtin-terminal-sleep',
    'builtin-terminal-list',
  ])
    await expect(section.locator(`[data-setting="${setting}"]`)).toBeVisible();
  // Off by default; the minutes show once it is on.
  const toggle = section.getByRole('switch', { name: '쉬는 세션 재우기' });
  await expect(toggle).not.toBeChecked();
  await expect(section.locator('[data-setting="builtin-terminal-sleep-minutes"]')).toHaveCount(0);
  await toggle.click();
  await expect(toggle).toBeChecked();
  const minutes = section.getByLabel('재우기까지');
  await expect(minutes).toHaveValue('30');
  await expect(minutes.locator('option')).toHaveText(['15분', '30분', '1시간', '2시간']);
  await minutes.selectOption('60');
  const saved = await page.evaluate(() => (window as any).saved);
  expect(saved).toContainEqual({ builtinTerminalSleep: true });
  expect(saved).toContainEqual({ builtinTerminalSleepMinutes: 60 });
  // The answers section stays in 일반.
  await expect(page.locator('[data-guide-section="answers"]')).toBeHidden();
  await section.screenshot({ path: '.local/settings-terminal.png' });
});

test('an asleep session is dimmed with no memory or PID; 깨우기 resumes it, 지우기 forgets it', async ({
  page,
}) => {
  await setup(page, { sleep: true });
  const nap = row(page, 'ao-5');
  await expect(nap).toHaveAttribute('data-state', 'asleep');
  await expect(nap).toContainText('잠듦');
  await expect(nap).toContainText('자는 코코');
  await expect(nap).toContainText('1시간 전 잠듦');
  await expect(nap).not.toContainText('메모리');
  await expect(nap).not.toContainText('PID');
  await expect(nap.getByRole('button', { name: '숨기기' })).toHaveCount(0);
  await expect(nap.getByRole('button', { name: '지금 재우기' })).toHaveCount(0);
  // Running ones offer 지금 재우기 while the option is on; the summary counts running ones only.
  await expect(list(page)).toContainText('3개 실행 중');
  // Only a session running one conversation of its own agent offers it.
  await expect(row(page, 'ao-2').getByRole('button', { name: '지금 재우기' })).toHaveCount(0);
  await row(page, 'ao-4').getByRole('button', { name: '지금 재우기' }).click();
  await expect(row(page, 'ao-4')).toHaveAttribute('data-state', 'asleep');
  await list(page).screenshot({ path: '.local/builtin-terminal-asleep.png' });
  await nap.getByRole('button', { name: '깨우기' }).click();
  await expect(row(page, 'ao-6')).toContainText('창 열림');
  await row(page, 'ao-4').getByRole('button', { name: '목록에서 지우기' }).click();
  await expect(row(page, 'ao-4')).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).acts)).toEqual([
    'sleep:ao-4',
    'wake:ao-5',
    'kill:ao-4',
  ]);
});

test('asleep sessions stay listed when no daemon runs, even with the setting off', async ({
  page,
}) => {
  await setup(page, { off: true, sleep: true, enabled: false });
  await expect(row(page, 'ao-5')).toContainText('잠듦');
  // Waking needs the built-in terminal: the button says why it is off.
  const wake = row(page, 'ao-5').getByRole('button', { name: '깨우기' });
  await expect(wake).toBeDisabled();
  await expect(wake).toHaveAttribute('title', /내장 터미널을 켜야/);
});

test('지금 재우기 is offered only with both the built-in terminal and sleeping on', async ({
  page,
}) => {
  await setup(page, { sleep: true, enabled: false });
  await expect(row(page, 'ao-1')).toContainText('버터');
  await expect(list(page).getByRole('button', { name: '지금 재우기' })).toHaveCount(0);
});

test('Settings › 터미널 테마 picks a theme for every terminal window, kept on this computer', async ({
  page,
}) => {
  await setup(page);
  const row = page.locator('[data-setting="term-theme"]');
  const pick = row.getByRole('combobox', { name: '터미널 테마' });
  await expect(pick).toHaveValue('dark');
  await expect(pick.locator('option')).toHaveText([
    '시스템 따라가기',
    '어두운(기본)',
    '밝은',
    '솔라라이즈드 어두운',
    '솔라라이즈드 밝은',
  ]);
  const swatch = row.getByRole('img', { name: '터미널 테마 미리 보기' });
  await expect(swatch).toHaveCSS('background-color', 'rgb(28, 28, 30)');
  await pick.selectOption('solarized-light');
  await expect(swatch).toHaveCSS('background-color', 'rgb(253, 246, 227)');
  expect(await page.evaluate(() => localStorage.getItem('office:term-theme'))).toBe(
    'solarized-light',
  );
  // Not an office preference: nothing is sent to the service.
  expect(await page.evaluate(() => (window as any).saved ?? [])).not.toContainEqual(
    expect.objectContaining({ termTheme: expect.anything() }),
  );
  await row.screenshot({ path: '.local/term-theme/settings-row.png' });
  // 시스템 따라가기: the swatch shows what the Mac's appearance draws, and follows it.
  await page.emulateMedia({ colorScheme: 'dark' });
  await pick.selectOption('system');
  await expect(swatch).toHaveCSS('background-color', 'rgb(28, 28, 30)');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(swatch).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});
