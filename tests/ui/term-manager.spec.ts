import { test, expect, type Page } from '@playwright/test';
import './korean';

// The terminal manager (터미널 관리 창): every built-in session in one window, the selected one
// drawn live, the others as a few preview rows. The desktop API is stubbed: no daemon, no PTY,
// no agent; each attach answers a restored screen naming its session.

const VIEWS: Record<string, string> = {
  'ao-1': '0b0e2a7c-3a5e-4c58-9d38-5d4e9a1f2b01',
  'ao-2': '0b0e2a7c-3a5e-4c58-9d38-5d4e9a1f2b02',
  'ao-3': '0b0e2a7c-3a5e-4c58-9d38-5d4e9a1f2b03',
  'ao-4': '0b0e2a7c-3a5e-4c58-9d38-5d4e9a1f2b04',
  'ao-6': '0b0e2a7c-3a5e-4c58-9d38-5d4e9a1f2b06',
};

interface Options {
  privacy?: boolean;
  /** `preferences.builtinTerminalPreview` as main reports it in the list. */
  preview?: 'message' | 'screen' | 'off';
  /** The session main already chose (a jump opened the manager there). */
  selected?: string;
  /** Sleeping idle sessions is on, and one session (ao-5) is asleep. */
  asleep?: boolean;
  /** The built-in terminal setting is off: asleep sessions cannot be woken. */
  wakeOff?: boolean;
}

async function setup(page: Page, options: Options = {}) {
  await page.setViewportSize({ width: 900, height: 520 });
  const now = Date.now();
  await page.addInitScript(
    ({ VIEWS, privacy, selected, now, preview, asleep, wakeOff }) => {
      const w = window as any;
      w.commands = [];
      w.selects = [];
      w.previews = [];
      w.acts = [];
      w.lists = 0;
      w.windowCalls = [];
      localStorage.setItem('office:onboarding:v1:live', 'seen');
      w.hidden = false;
      Object.defineProperty(document, 'visibilityState', {
        get: () => (w.hidden ? 'hidden' : 'visible'),
      });
      w.setHidden = (hidden: boolean) => {
        w.hidden = hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      };
      const rows = [
        {
          id: 'ao-1',
          program: 'claude',
          cwd: '/Users/me/work/app',
          agents: [
            { id: 's1', name: '버터', alias: '버터', title: '로그인 고치기', provider: 'claude' },
          ],
          project: { key: 'repo:app', name: 'app' },
          startedAt: now - 60_000,
          pid: 4242,
          rss: 214 * 1024 * 1024,
          windowOpen: true,
          attached: 1,
          output: 100,
        },
        {
          id: 'ao-2',
          program: 'codex',
          cwd: '/Users/me/work/b',
          agents: [],
          project: { key: '/Users/me/work/b', name: 'b' },
          startedAt: now - 3600_000,
          pid: 4343,
          rss: 80 * 1024 * 1024,
          windowOpen: false,
          attached: 0,
          output: 100,
        },
        {
          id: 'ao-3',
          program: 'claude',
          cwd: '/Users/me/work/c',
          agents: [],
          project: { key: '/Users/me/work/c', name: 'c' },
          startedAt: now - 7200_000,
          pid: 4444,
          exit: { code: 0, signal: null, at: now - 30_000 },
          windowOpen: false,
          attached: 0,
          output: 100,
        },
        // A second Claude in the same project, known by its session title.
        {
          id: 'ao-4',
          program: 'claude',
          cwd: '/Users/me/work/app',
          agents: [
            {
              id: 's4',
              name: '테스트 정리',
              title: '테스트 정리',
              provider: 'claude',
              said: '테스트 12개를 정리했어요. 남은 실패는 로그인 쪽 하나예요.',
            },
          ],
          project: { key: 'repo:app', name: 'app' },
          startedAt: now - 120_000,
          pid: 4545,
          windowOpen: false,
          attached: 0,
          output: 100,
        },
      ];
      // Asleep (잠듦): its agent ended to free memory; no process, no memory.
      if (asleep)
        (rows as any[]).splice(3, 0, {
          id: 'ao-5',
          program: 'claude',
          cwd: '/Users/me/work/app',
          agents: [
            {
              id: 's5',
              name: '자는 코코',
              alias: '자는 코코',
              provider: 'claude',
              said: '로그인 고쳤어요',
            },
          ],
          project: { key: 'repo:app', name: 'app' },
          startedAt: now - 5 * 3600_000,
          pid: 0,
          windowOpen: false,
          attached: 0,
          asleep: { at: now - 3600_000 },
        });
      const masked = (r: any) =>
        privacy ? { ...r, program: '', cwd: '', agents: [], project: undefined } : r;
      w.office = {
        snapshot: async () => ({}),
        subscribe: () => () => {},
        termManager: {
          list: async () => {
            w.lists++;
            // The second session keeps printing.
            rows[1].output += 50;
            return {
              supported: true,
              hidden: !!privacy,
              ...(preview && { preview }),
              ...(asleep && !wakeOff && { sleep: true }),
              ...(wakeOff && { wakeOff: true }),
              daemon: { pid: 9, startedAt: now, rss: 72 * 1024 * 1024, live: 2, sessions: 3 },
              sessions: structuredClone(rows.map(masked)),
            };
          },
          selected: async () => selected ?? null,
          select: async (id: string) => {
            w.selects.push(id);
            const r = rows.find((x) => x.id === id)!;
            return { session: id, title: `${r.program} · ${r.cwd.split('/').pop()}`, cwd: r.cwd };
          },
          preview: async (ids: string[]) => {
            w.previews.push(ids);
            return Object.fromEntries(
              ids.map((id) => [
                id,
                {
                  lines: [`${id} earlier`, `me@mac ${id} % npm run dev`],
                  title: id === 'ao-4' ? '✳ Claude Code' : '',
                },
              ]),
            );
          },
          act: async (id: string, what: string) => {
            w.acts.push([id, what]);
            // Main resumes its conversation in a new session and selects that one here.
            const at = rows.findIndex((x: any) => x.id === id && x.asleep);
            if (what === 'wake' && at >= 0) {
              const { asleep: _gone, ...awake } = rows[at] as any;
              rows[at] = { ...awake, id: 'ao-6', pid: 4646, rss: 300 * 1024 * 1024 };
              setTimeout(() => w.mainSelects?.('ao-6'), 0);
            }
            return true;
          },
          onSelect: (cb: (id: string) => void) => {
            w.mainSelects = cb;
            return () => {};
          },
        },
        term: {
          command: async (c: any) => {
            w.commands.push(c.type === 'resize' ? { type: 'resize' } : c);
            if (c.type === 'attach')
              return {
                viewId: VIEWS[c.session],
                restore: `restored-${c.session}`,
                cols: 80,
                rows: 20,
              };
            if (c.type === 'kill') return false;
          },
          input: () => {},
          onData: (cb: (id: string, data: string) => void) => {
            w.emitData = cb;
            return () => {};
          },
          onResync: () => () => {},
          onLost: () => () => {},
          onExit: () => () => {},
          window: async (what: string) => {
            w.windowCalls.push(what);
            if (what === 'top') return false;
          },
        },
      };
    },
    {
      VIEWS,
      privacy: !!options.privacy,
      selected: options.selected,
      now,
      preview: options.preview,
      asleep: !!options.asleep,
      wakeOff: !!options.wakeOff,
    },
  );
  await page.goto('/#terms');
}

const commands = (page: Page) => page.evaluate(() => (window as any).commands as any[]);
/** Views attached and not detached yet. */
const live = async (page: Page) => {
  const on = new Set<string>();
  for (const c of await commands(page)) {
    if (c.type === 'attach') on.add(c.session);
    if (c.type === 'detach')
      for (const [session, view] of Object.entries(VIEWS))
        if (view === c.viewId) on.delete(session);
  }
  return [...on];
};
const screenText = (page: Page) => page.locator('.xterm-rows').innerText();
const list = (page: Page) => page.getByRole('navigation', { name: '내장 터미널 세션' });

test('lists the sessions, shows the newest live and previews the others', async ({ page }) => {
  await setup(page);
  const nav = list(page);
  const first = nav.locator('li[data-term-session="ao-1"]');
  await expect(first.getByText('버터')).toBeVisible();
  await expect(first.getByText('claude')).toBeVisible();
  // Grouped by project, the most recent first; two Claude sessions told apart by name.
  await expect(nav.locator('.term-manager-group-head')).toHaveText(['app2', 'b1', 'c1']);
  expect(
    await nav
      .locator('li[data-term-session]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-term-session'))),
  ).toEqual(['ao-1', 'ao-4', 'ao-2', 'ao-3']);
  await expect(nav.locator('li[data-term-session="ao-4"] b')).toHaveText('테스트 정리');
  // No conversation linked: what was typed at its prompt.
  await expect(nav.locator('li[data-term-session="ao-2"] b')).toHaveText('npm run dev');
  await expect(nav.locator('li[data-term-session="ao-2"] b')).toHaveAttribute(
    'data-title-source',
    'prompt',
  );
  await expect(first.getByText('창 열림')).toBeVisible();
  await expect(first.getByText('214 MB')).toBeVisible();
  await expect(nav.locator('li[data-term-session="ao-2"]').getByText('뒤에서')).toBeVisible();
  await expect(nav.locator('li[data-term-session="ao-3"]').getByText('끝남')).toBeVisible();
  // The newest is selected and drawn live, through its own session.
  await expect(first).toHaveAttribute('aria-current', 'true');
  await expect.poll(() => screenText(page)).toContain('restored-ao-1');
  expect(await live(page)).toEqual(['ao-1']);
  // The terminal's bar carries the row's name, not the program and folder.
  await expect(page.locator('.term-manager-view .mini-shell-bar b')).toHaveText('버터');
  // The others: a conversation's latest message, never its screen; with no conversation, a few
  // rows of its screen. The selected and the ended one have none.
  const said = nav.locator('li[data-term-session="ao-4"] .term-manager-preview');
  await expect(said).toHaveAttribute('data-preview', 'message');
  await expect(said).toHaveText('테스트 12개를 정리했어요. 남은 실패는 로그인 쪽 하나예요.');
  const screen = nav.locator('li[data-term-session="ao-2"] .term-manager-preview');
  await expect(screen).toHaveAttribute('data-preview', 'screen');
  await expect(screen).toContainText('ao-2 earlier');
  await expect(first.locator('.term-manager-preview')).toHaveCount(0);
  // Only screens that are shown are read; the selected one once on its own (for its name only).
  const asked: string[][] = await page.evaluate(() => (window as any).previews);
  expect(asked).toContainEqual(['ao-2']);
  expect(asked).toContainEqual(['ao-1']);
  expect(asked.flat()).not.toContain('ao-4');
  // A session printing since the last list is marked busy.
  await expect
    .poll(() =>
      nav.locator('li[data-term-session="ao-2"] .term-manager-dot').getAttribute('data-busy'),
    )
    .toBe('true');
  await page.screenshot({ path: '.local/term-manager.png', animations: 'disabled' });
  await page.screenshot({ path: '.local/term-groups.png', animations: 'disabled' });
});

test('the screen preview setting shows every running screen', async ({ page }) => {
  await setup(page, { preview: 'screen' });
  const nav = list(page);
  const row4 = nav.locator('li[data-term-session="ao-4"] .term-manager-preview');
  await expect(row4).toHaveAttribute('data-preview', 'screen');
  await expect(row4).toContainText('ao-4 earlier');
  expect(await page.evaluate(() => (window as any).previews)).toContainEqual(['ao-4', 'ao-2']);
});

test('the preview setting off: no preview, screens read only to name a row', async ({ page }) => {
  await setup(page, { preview: 'off' });
  const nav = list(page);
  await expect(nav.locator('li[data-term-session="ao-2"] b')).toHaveText('npm run dev');
  await expect(nav.locator('.term-manager-preview')).toHaveCount(0);
  const asked: string[][] = await page.evaluate(() => (window as any).previews);
  expect(asked.flat()).not.toContain('ao-4');
});

test('switching detaches the previous view, so only one is ever attached', async ({ page }) => {
  await setup(page);
  await expect.poll(() => screenText(page)).toContain('restored-ao-1');
  await list(page).locator('li[data-term-session="ao-2"] .term-manager-row').click();
  await expect.poll(() => screenText(page)).toContain('restored-ao-2');
  await expect.poll(() => live(page)).toEqual(['ao-2']);
  const all = await commands(page);
  expect(all.find((c) => c.type === 'detach')?.viewId).toBe(VIEWS['ao-1']);
  // The ended one still shows its last screen, still one view at a time.
  await list(page).locator('li[data-term-session="ao-3"] .term-manager-row').click();
  await expect.poll(() => screenText(page)).toContain('restored-ao-3');
  await expect.poll(() => live(page)).toEqual(['ao-3']);
  expect(await page.evaluate(() => (window as any).selects)).toEqual(['ao-1', 'ao-2', 'ao-3']);
});

test('⌘1 / ⌘2 and ⌘⇧] select rows; ⌘W closes the window only', async ({ page }) => {
  await setup(page);
  await expect.poll(() => screenText(page)).toContain('restored-ao-1');
  await page.locator('.xterm').click();
  // The numbers follow the grouped order: app (ao-1, ao-4), then b (ao-2).
  await page.keyboard.press('Meta+3');
  await expect(list(page).locator('li[data-term-session="ao-2"]')).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect.poll(() => live(page)).toEqual(['ao-2']);
  await page.keyboard.press('Meta+1');
  await expect.poll(() => live(page)).toEqual(['ao-1']);
  await page.keyboard.press('Meta+Shift+BracketRight');
  await expect.poll(() => live(page)).toEqual(['ao-4']);
  await page.keyboard.press('Meta+w');
  await expect.poll(() => page.evaluate(() => (window as any).windowCalls)).toContain('close');
  expect((await commands(page)).filter((c) => c.type === 'kill')).toHaveLength(0);
});

test('a session main chooses (a jump) is shown, also while open', async ({ page }) => {
  await setup(page, { selected: 'ao-2' });
  await expect.poll(() => screenText(page)).toContain('restored-ao-2');
  await page.evaluate(() => (window as any).mainSelects('ao-1'));
  await expect.poll(() => live(page)).toEqual(['ao-1']);
});

test('a selected session with no conversation is still named, and follows its title', async ({
  page,
}) => {
  await setup(page, { selected: 'ao-2' });
  await expect.poll(() => screenText(page)).toContain('restored-ao-2');
  const name = list(page).locator('li[data-term-session="ao-2"] b');
  // Read once when chosen (it is never among the previews while selected).
  await expect(name).toHaveText('npm run dev');
  expect(await page.evaluate(() => (window as any).previews)).toContainEqual(['ao-2']);
  // Its program sets a title on the live view: the row follows, with no extra read.
  const reads = await page.evaluate(() => (window as any).previews.length);
  await page.evaluate(
    (view) => (window as any).emitData(view, '\x1b]0;dev server\x07'),
    VIEWS['ao-2'],
  );
  await expect(name).toHaveText('dev server');
  await expect(name).toHaveAttribute('data-title-source', 'terminal');
  expect(await page.evaluate(() => (window as any).previews.length)).toBeLessThanOrEqual(reads + 1);
});

test('nothing is read while the window is hidden', async ({ page }) => {
  await setup(page);
  await expect.poll(() => page.evaluate(() => (window as any).previews.length)).toBeGreaterThan(0);
  await page.evaluate(() => (window as any).setHidden(true));
  // The view detaches too (TermPanel follows the window's visibility).
  await expect.poll(() => live(page)).toEqual([]);
  const before = await page.evaluate(() => {
    const w = window as any;
    return { previews: w.previews.length, lists: w.lists };
  });
  await page.waitForTimeout(5_600);
  const after = await page.evaluate(() => {
    const w = window as any;
    return { previews: w.previews.length, lists: w.lists };
  });
  expect(after).toEqual(before);
  await page.evaluate(() => (window as any).setHidden(false));
  await expect
    .poll(() => page.evaluate(() => (window as any).previews.length))
    .toBeGreaterThan(before.previews);
  await expect.poll(() => live(page)).toEqual(['ao-1']);
});

test('hidden screen content: no names, folders, previews or terminal', async ({ page }) => {
  await setup(page, { privacy: true });
  const nav = list(page);
  await expect(nav.locator('li[data-term-session="ao-1"]').getByText('ao-1')).toBeVisible();
  await expect(
    page.getByText('화면 내용을 숨기는 동안에는 보여주지 않아요.').first(),
  ).toBeVisible();
  await expect(nav.getByText('버터')).toHaveCount(0);
  await expect(nav.getByText('/Users/me')).toHaveCount(0);
  await expect(nav.getByText('~/work/app')).toHaveCount(0);
  await expect(nav.locator('.term-manager-group-head')).toHaveCount(0);
  await expect(nav.getByText('테스트 정리')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => (window as any).previews.length)).toBe(0);
  expect(await page.evaluate(() => (window as any).selects.length)).toBe(0);
  expect((await commands(page)).filter((c) => c.type === 'attach')).toHaveLength(0);
  await nav.locator('li[data-term-session="ao-1"]').hover();
  await expect(nav.getByRole('button', { name: '개별 창' }).first()).toBeDisabled();
});

test('a row hides its own window or ends its session through main', async ({ page }) => {
  await setup(page);
  await expect.poll(() => screenText(page)).toContain('restored-ao-1');
  const first = list(page).locator('li[data-term-session="ao-1"]');
  await first.hover();
  await first.getByRole('button', { name: '창 숨기기' }).click();
  const second = list(page).locator('li[data-term-session="ao-2"]');
  await second.hover();
  // No window of its own: nothing to hide.
  await expect(second.getByRole('button', { name: '창 숨기기' })).toBeDisabled();
  await second.getByRole('button', { name: '종료' }).click();
  await second.getByRole('button', { name: '개별 창' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as any).acts))
    .toEqual([
      ['ao-1', 'hide'],
      ['ao-2', 'kill'],
      ['ao-2', 'open'],
    ]);
  // An ended session cannot be ended again: it offers 이어서 다시 열기 (none known here) and 닫기.
  const ended = list(page).locator('li[data-term-session="ao-3"]');
  await ended.hover();
  await expect(ended.getByRole('button', { name: '종료' })).toHaveCount(0);
  await expect(ended.getByRole('button', { name: '이어서 다시 열기' })).toBeDisabled();
  await expect(ended.getByRole('button', { name: '닫기' })).toBeEnabled();
});

test('an asleep session is dimmed with no memory; choosing it wakes it into a new session', async ({
  page,
}) => {
  await setup(page, { asleep: true });
  const nav = list(page);
  const nap = nav.locator('li[data-term-session="ao-5"]');
  await expect(nap).toHaveAttribute('data-state', 'asleep');
  await expect(nap.getByText('잠듦')).toBeVisible();
  await expect(nap.getByText('자는 코코')).toBeVisible();
  await expect(nap).not.toContainText('MB');
  // Never selected on its own, never previewed: the newest running one is shown.
  await expect.poll(() => screenText(page)).toContain('restored-ao-1');
  const asked = (await page.evaluate(() => (window as any).previews)) as string[][];
  expect(asked.flat()).not.toContain('ao-5');
  // Its conversation's last message stands in for a screen it no longer has.
  await expect(nap.locator('.term-manager-preview')).toHaveText('로그인 고쳤어요');
  await expect(nap.locator('.term-manager-preview')).toHaveAttribute('data-preview', 'message');
  // Running ones first, then the asleep one, then the ended one.
  expect(
    await nav
      .locator('li[data-term-session]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-term-session'))),
  ).toEqual(['ao-1', 'ao-4', 'ao-5', 'ao-2', 'ao-3']);
  // A running session offers 지금 재우기 while the option is on.
  await nav.locator('li[data-term-session="ao-4"]').hover();
  await expect(
    nav.locator('li[data-term-session="ao-4"]').getByRole('button', { name: '지금 재우기' }),
  ).toBeVisible();
  await page.screenshot({ path: '.local/term-manager-asleep.png', animations: 'disabled' });
  // Stepping (⌃Tab) passes over it: only an explicit choice wakes one.
  await nav.locator('li[data-term-session="ao-4"] .term-manager-row').click();
  await expect.poll(() => screenText(page)).toContain('restored-ao-4');
  await page.keyboard.press('Control+Tab');
  await expect.poll(() => screenText(page)).toContain('restored-ao-2');
  expect(await page.evaluate(() => (window as any).acts)).toEqual([]);
  // Choosing it wakes it (never a select of the asleep id); main then shows the new session.
  await nap.locator('.term-manager-row').click();
  await expect
    .poll(() => page.evaluate(() => (window as any).acts))
    .toContainEqual(['ao-5', 'wake']);
  await expect.poll(() => screenText(page)).toContain('restored-ao-6');
  expect(await page.evaluate(() => (window as any).selects)).not.toContain('ao-5');
  await expect(nav.locator('li[data-term-session="ao-6"]')).not.toHaveAttribute(
    'data-state',
    'asleep',
  );
});

test('without the option, rows offer no 지금 재우기', async ({ page }) => {
  await setup(page);
  await list(page).locator('li[data-term-session="ao-1"]').hover();
  await expect(list(page).getByRole('button', { name: '창 숨기기' }).first()).toBeVisible();
  await expect(list(page).getByRole('button', { name: '지금 재우기' })).toHaveCount(0);
});

test('with the built-in terminal off, an asleep row says so instead of waking', async ({
  page,
}) => {
  await setup(page, { asleep: true, wakeOff: true });
  const nap = list(page).locator('li[data-term-session="ao-5"]');
  await nap.locator('.term-manager-row').click();
  await expect(page.locator('.mini-shell-note')).toContainText('내장 터미널을 켜야 깨울 수 있어요');
  await nap.hover();
  await expect(nap.getByRole('button', { name: '깨우기' })).toBeDisabled();
  // No 지금 재우기 while sleeping is not offered.
  await list(page).locator('li[data-term-session="ao-4"]').hover();
  await expect(list(page).getByRole('button', { name: '지금 재우기' })).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).acts)).toEqual([]);
});

// Settings › 터미널 테마: the terminal and the list beside it take one theme together.
const bg = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((e) => getComputedStyle(e).backgroundColor);
const accentOf = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--accent').trim());

test('by default the list beside the dark terminal is dark too, even on a light Mac', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await setup(page);
  await expect(page.locator('.xterm-rows')).toContainText('restored-ao-1');
  await expect(page.locator('html')).toHaveAttribute('data-term-theme', 'dark');
  expect(await bg(page, '.term-manager-list')).toBe('rgb(35, 35, 37)');
  expect(await bg(page, '.term-manager-view')).toBe('rgb(28, 28, 30)');
  expect(await bg(page, '.term-manager-bar')).toBe('rgb(35, 35, 37)');
  // The accent takes its dark tone in a dark terminal window (blue: #0a84ff).
  expect(await accentOf(page)).toBe('#0a84ff');
  await page.screenshot({ path: '.local/term-theme/manager-dark.png' });
});

for (const [theme, list, term] of [
  ['light', 'rgb(245, 245, 247)', 'rgb(255, 255, 255)'],
  ['solarized-dark', 'rgb(7, 54, 66)', 'rgb(0, 43, 54)'],
  ['solarized-light', 'rgb(238, 232, 213)', 'rgb(253, 246, 227)'],
] as const) {
  test(`the ${theme} theme colours the terminal and its list together`, async ({ page }) => {
    await page.addInitScript((theme) => localStorage.setItem('office:term-theme', theme), theme);
    await setup(page);
    await expect(page.locator('.xterm-rows')).toContainText('restored-ao-1');
    expect(await bg(page, '.term-manager-list')).toBe(list);
    expect(await bg(page, '.term-manager-view')).toBe(term);
    // xterm draws its own background from the palette.
    await expect.poll(() => bg(page, '.xterm-scrollable-element')).toBe(term);
    await page.screenshot({ path: `.local/term-theme/manager-${theme}.png` });
  });
}

test('system follows the appearance; a change from the settings window applies live', async ({
  page,
  context,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('office:term-theme', 'system');
      localStorage.setItem('office:accent:v1', JSON.stringify('green'));
      document.documentElement.dataset.accent = 'green';
      sessionStorage.setItem('seeded', '1');
    }
  });
  await setup(page);
  await expect(page.locator('.xterm-rows')).toContainText('restored-ao-1');
  await expect(page.locator('html')).toHaveAttribute('data-term-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-term-theme', 'light');
  await expect.poll(() => bg(page, '.xterm-scrollable-element')).toBe('rgb(255, 255, 255)');
  // A light terminal window takes the accent's light tone (green: #157034).
  expect(await accentOf(page)).toBe('#157034');
  // Another window (Settings) saves a new theme: the storage event brings it here.
  const other = await context.newPage();
  await other.goto('/?lang=ko#terms');
  await other.evaluate(() => localStorage.setItem('office:term-theme', 'solarized-dark'));
  await expect(page.locator('html')).toHaveAttribute('data-term-theme', 'solarized-dark');
  await expect.poll(() => bg(page, '.xterm-scrollable-element')).toBe('rgb(0, 43, 54)');
  expect(await accentOf(page)).toBe('#3dd068');
});
