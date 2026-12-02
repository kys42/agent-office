import { _electron as electron, expect } from 'playwright/test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { focusTests, quietEnv } from './quiet-smoke.mjs';

// Every step here is about which card window holds the OS focus: it only means something when
// the app may take the screen.
if (!focusTests) {
  console.log(
    'Card windows smoke skipped: run with AGENT_OFFICE_FOCUS_TESTS=1 when the screen is free.',
  );
  process.exit(0);
}

const temp = await mkdtemp(path.join(os.tmpdir(), 'agent-office-cards-'));
const now = new Date().toISOString();
const sources = Object.fromEntries(
  ['claude', 'codex', 'openclaw'].map((p) => [p, path.join(temp, p)]),
);
const jsonl = async (file, rows) => {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
};
await jsonl(path.join(sources.claude, 'projects', 'demo', 'claude.jsonl'), [
  {
    type: 'user',
    sessionId: 'claude-test',
    timestamp: now,
    cwd: '/tmp/card-test',
    message: { role: 'user', content: '팝업 카드를 확인해 주세요' },
  },
  {
    type: 'assistant',
    sessionId: 'claude-test',
    timestamp: now,
    message: {
      id: 'm1',
      role: 'assistant',
      content: [{ type: 'text', text: '합성 Claude 카드입니다.' }],
      stop_reason: 'end_turn',
    },
  },
]);
await jsonl(path.join(sources.codex, 'sessions', 'codex.jsonl'), [
  { type: 'session_meta', timestamp: now, payload: { id: 'codex-test', cwd: '/tmp/card-test' } },
  {
    type: 'response_item',
    timestamp: now,
    payload: {
      type: 'message',
      role: 'user',
      content: [{ type: 'input_text', text: '위치를 기억해 주세요' }],
    },
  },
]);
await jsonl(path.join(sources.openclaw, 'agents', 'test', 'sessions', 'claw.jsonl'), [
  { type: 'session', id: 'claw-test', timestamp: now, cwd: '/tmp/card-test' },
  {
    type: 'message',
    id: 'm',
    timestamp: now,
    message: {
      role: 'assistant',
      content: [{ type: 'text', text: '합성 세 번째 카드입니다.' }],
      stopReason: 'stop',
    },
  },
]);
const launch = () =>
  electron.launch({
    executablePath: process.env.AGENT_OFFICE_EXECUTABLE,
    args: [
      ...(process.env.AGENT_OFFICE_EXECUTABLE ? [] : ['.']),
      `--user-data-dir=${path.join(temp, 'profile')}`,
    ],
    env: {
      ...process.env,
      ...quietEnv,
      AGENT_OFFICE_DATA_DIR: path.join(temp, 'data'),
      CLAUDE_CONFIG_DIR: sources.claude,
      CODEX_HOME: sources.codex,
      OPENCLAW_STATE_DIR: sources.openclaw,
      AGENT_OFFICE_GEMINI_DIR: path.join(sources.openclaw, '..', 'gemini'),
    },
  });
let app;
try {
  app = await launch();
  const main = await app.firstWindow();
  await main.locator('.office-guide').waitFor();
  await main.getByRole('button', { name: /^(Explore on my own|직접 둘러볼게요)$/ }).click();
  await main.evaluate(() => window.office.preferences({ locale: 'ko' }));
  const [dock] = await Promise.all([
    app.waitForEvent('window'),
    main.evaluate(() => window.office.window('mini')),
  ]);
  await dock.waitForFunction(() => !!window.office);
  const open = (id) =>
    dock.evaluate(
      (id) => window.office.card('open', { id }, { x: 1000, y: 700, width: 120, height: 60 }),
      id,
    );
  const newCard = async (id) => {
    const [p] = await Promise.all([app.waitForEvent('window'), open(id)]);
    await p.waitForFunction(() => !!window.office);
    await p.bringToFront();
    await p.evaluate(() => window.office.card('focus'));
    await p.locator('.inspector-card').waitFor();
    await p.waitForFunction(() => document.hasFocus());
    return p;
  };
  const visible = async (p) => (await app.browserWindow(p)).evaluate((w) => w.isVisible());
  const bounds = async (p) => (await app.browserWindow(p)).evaluate((w) => w.getBounds());
  const cardsCount = () => app.windows().filter((p) => p.url().endsWith('#card')).length;
  // macOS: a card panel (preview, pinned, on top) made key while another app is active only blinks
  // its cursor, so opening one or pressing into its text box (`card('focus')`) activates the app
  // (#417) — but only while that cannot switch to the Space of another window: here the big office
  // is hidden behind the desk panel, so the first card does. Every card panel, a plain pinned one
  // too, is on every Space (macOS keeps a `type: 'panel'` window there whatever
  // `setVisibleOnAllWorkspaces` says), so panels alone never block it; a shown single-Space window
  // (the big office) does (`cardActivatesApp`).
  if (process.platform === 'darwin')
    await app.evaluate(({ app }) => {
      globalThis.cardAppFocusCalls = 0;
      const focus = app.focus.bind(app);
      app.focus = (...args) => {
        globalThis.cardAppFocusCalls++;
        return focus(...args);
      };
    });
  const appFocusCalls = () => app.evaluate(() => globalThis.cardAppFocusCalls);
  const a = await newCard('codex:codex-test');
  const aw = await app.browserWindow(a);
  if (process.platform === 'darwin')
    assert.equal(await aw.evaluate((w) => w.isVisibleOnAllWorkspaces()), true);
  if (process.platform === 'darwin')
    assert.ok(
      (await appFocusCalls()) > 0,
      'a card opened from the desk panel, the big office hidden, activates the app',
    );
  const desired = await app.evaluate(({ screen }) => {
    const area = screen.getPrimaryDisplay().workArea;
    return { x: area.x + 40, y: area.y + 40, width: 500, height: Math.min(640, area.height - 40) };
  });
  await aw.evaluate((w, b) => {
    w.setBounds(b);
    w.emit('resized');
  }, desired);
  await a.bringToFront();
  await a.waitForFunction(() => document.hasFocus());
  await a.getByRole('button', { name: '위치 기억', exact: true }).click();
  await expect(a.getByRole('button', { name: '위치 기억', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const remembered = await bounds(a);
  await a.evaluate(() => window.office.card('close'));
  await open('codex:codex-test');
  await a.locator('.inspector-card').waitFor();
  assert.deepEqual(await bounds(a), remembered, 'another anchor does not move a remembered popup');
  await a.locator('.card-composer textarea').fill('A의 미전송 글');
  await a.locator('.card-head .card-pin').click();
  await expect(a.locator('.card-head .card-pin')).toHaveAttribute('aria-pressed', 'true');
  // Pinned means kept open, not kept on top: other windows may cover it.
  assert.equal(await aw.evaluate((w) => w.isAlwaysOnTop()), false, 'a pinned card is ordinary');
  const titleA = await a.locator('.card-head h2').textContent();
  // A is pinned now: still a panel, so still on every Space. Showing it cannot switch Spaces.
  if (process.platform === 'darwin') {
    assert.equal(await aw.evaluate((w) => w.isVisibleOnAllWorkspaces()), true, 'pinned panel');
    await app.evaluate(() => (globalThis.cardAppFocusCalls = 0));
  }
  const b = await newCard('claude:claude-test');
  await b.locator('.card-head .card-pin').click();
  await expect(b.locator('.card-head .card-pin')).toHaveAttribute('aria-pressed', 'true');
  await b.locator('.card-composer textarea').fill('B의 미전송 글');
  assert.deepEqual(await bounds(a), remembered, 'pinning never repositions an existing card');
  assert.notDeepEqual(await bounds(b), remembered, 'new popup leaves the pinned header reachable');
  assert.equal(await a.locator('.card-head h2').textContent(), titleA);
  await expect(a.locator('.card-composer textarea')).toHaveValue('A의 미전송 글');
  const count = cardsCount();
  await open('codex:codex-test');
  assert.equal(cardsCount(), count, 'opening a pinned colleague reuses its window');
  await expect(a.locator('.card-composer textarea')).toHaveValue('A의 미전송 글');
  const bookmark = await a.evaluate(async () => {
    const s = await window.office.detail('codex:codex-test');
    const e = s.events.find((e) => e.kind === 'user');
    if (!e) throw Error('Synthetic bookmark event missing');
    return (await window.office.bookmark(s.id, e.id, '')).bookmark;
  });
  await a.bringToFront();
  await a.getByRole('tab', { name: '기억 메모', exact: true }).click();
  await a
    .locator('.bookmark-card')
    .getByRole('button', { name: '원문 대화로 이동', exact: true })
    .click();
  await expect(a.locator('.conversation-message.is-focused')).toHaveCount(1);
  await a.getByRole('tab', { name: '작업 정보', exact: true }).click();
  const titleB = await b.locator('.card-head h2').textContent();
  await b.evaluate(
    (bookmark) =>
      window.office.card('select', {
        id: bookmark.sessionId,
        bookmark: { eventId: bookmark.eventId, at: bookmark.at },
      }),
    bookmark,
  );
  await expect(a.getByRole('tab', { name: '대화', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(a.locator('.conversation-message.is-focused')).toHaveCount(1);
  assert.equal(
    await b.locator('.card-head h2').textContent(),
    titleB,
    'bookmark reuse leaves its source pinned card alone',
  );
  assert.equal(cardsCount(), count, 'bookmark navigation reuses the destination pinned card');
  await assert.rejects(() =>
    b.evaluate(() =>
      window.office.card('select', {
        id: 'codex:codex-test',
        bookmark: { eventId: 'x'.repeat(1001), at: 1 },
      }),
    ),
  );
  const clawId = await main.evaluate(
    async () =>
      (await window.office.snapshot()).sessions.find((s) => s.provider === 'openclaw')?.id,
  );
  assert.ok(clawId);
  const c = await newCard(clawId);
  await b.evaluate((id) => window.office.card('select', { id }), clawId);
  await expect
    .poll(() => b.evaluate(async () => (await window.office.cardState()).target.id))
    .toBe(clawId);
  await expect.poll(() => visible(c)).toBe(false);
  await assert.rejects(() => c.evaluate(() => window.office.card('pin-on')));
  assert.equal((await b.evaluate(() => window.office.cardState())).pinned, true);
  await b.evaluate(() => window.office.card('select', { id: 'claude:claude-test' }));
  await open(clawId);
  await c.locator('.inspector-card').waitFor();
  await c.bringToFront();
  await c.waitForTimeout(600);
  await aw.evaluate((w) => w.focus());
  await expect.poll(() => visible(c)).toBe(false);
  assert.equal(await visible(a), true);
  assert.equal(await visible(b), true, 'blur closes only the ordinary preview');
  await assert.rejects(() => main.evaluate(() => window.office.card('pin-on')));
  await assert.rejects(() => main.evaluate(() => window.office.card('pin-top')));
  await b.bringToFront();
  const bw = await app.browserWindow(b);
  // The pin's next state: pinned on top. Still kept open, now above other windows.
  await expect(b.locator('.card-head .card-pin')).toHaveAttribute('data-pin', 'pinned');
  await b.locator('.card-head .card-pin').click();
  await expect(b.locator('.card-head .card-pin')).toHaveAttribute('data-pin', 'top');
  await expect(b.locator('.card-head .card-pin')).toHaveAccessibleName(
    '이 카드 고정: 맨 위 고정 → 고정 안 함',
  );
  assert.equal(await bw.evaluate((w) => w.isAlwaysOnTop()), true, 'pinned on top floats');
  assert.equal(await visible(c), false, 'pinning on top leaves the hidden preview alone');
  await aw.evaluate((w) => w.focus());
  await b.waitForTimeout(700);
  assert.equal(await visible(b), true, 'a card pinned on top stays when focus leaves');
  if (process.platform === 'darwin') {
    assert.ok(
      (await appFocusCalls()) > 0,
      'pinned and on-top card panels, the big office hidden, still activate the app',
    );
    // The big office shown (an ordinary window on one Space): on the Space on screen, activating
    // moves nothing, so card panels still do; once the person changes Spaces it may be elsewhere,
    // and no card panel activates the app, so the screen never moves to its Space (#386).
    const mw = await app.browserWindow(main);
    assert.equal(await mw.evaluate((w) => w.isVisibleOnAllWorkspaces()), false, 'one Space');
    await mw.evaluate((w) => w.showInactive());
    await app.evaluate(() => (globalThis.cardAppFocusCalls = 0));
    await b.evaluate(() => window.office.card('focus'));
    assert.ok((await appFocusCalls()) > 0, 'a big office shown on this Space lets a card activate');
    await app.evaluate(({ systemPreferences }) =>
      systemPreferences.postWorkspaceNotification(
        'NSWorkspaceActiveSpaceDidChangeNotification',
        {},
      ),
    );
    await app.evaluate(() => (globalThis.cardAppFocusCalls = 0));
    await b.evaluate(() => window.office.card('focus'));
    await a.evaluate(() => window.office.card('focus'));
    assert.equal(
      await appFocusCalls(),
      0,
      'a big office maybe on another Space keeps card panels from activating',
    );
    await mw.evaluate((w) => w.hide());
  }
  assert.equal(await aw.evaluate((w) => w.isAlwaysOnTop()), false, 'other pins stay ordinary');
  await b.bringToFront();
  // …and the cycle's last step returns it to the preview.
  await b.locator('.card-head .card-pin').click();
  await expect(b.locator('.card-head .card-pin')).toHaveAttribute('aria-pressed', 'false');
  await expect(b.locator('.card-head .card-pin')).toHaveAttribute('data-pin', 'off');
  assert.equal(await bw.evaluate((w) => w.isAlwaysOnTop()), true, 'the preview floats again');
  await expect.poll(() => c.isClosed()).toBe(true);
  await expect(b.locator('.card-composer textarea')).toHaveValue('B의 미전송 글');
  await b.locator('.card-head .card-pin').click();
  await a.bringToFront();
  await a.getByRole('button', { name: '업무 카드 닫기', exact: true }).click();
  await expect.poll(() => a.isClosed()).toBe(true);
  assert.equal(await visible(b), true, 'closing one pinned window leaves the other alone');
  const reopened = await newCard('codex:codex-test');
  await expect(reopened.locator('.card-composer textarea')).toHaveValue('A의 미전송 글');
  await expect(reopened.getByRole('button', { name: '인수인계 꾸리기' })).toHaveCount(0);
  await expect(
    reopened.locator('.card-head').getByRole('button', { name: '사무실에 고정', exact: true }),
  ).toHaveCount(0);
  await reopened.getByRole('button', { name: '카드 메뉴', exact: true }).click();
  await expect(
    reopened.getByRole('menuitem', { name: '사무실에 고정', exact: true }),
  ).toBeVisible();
  await reopened.keyboard.press('Escape');
  await reopened.screenshot({ path: '.local/popup-position-and-pin.png' });
  await b.screenshot({ path: '.local/popup-pinned-colleague.png' });
  // B is still pinned as the app quits: it comes back where it was.
  const pinnedAt = await bounds(b);
  await app.close();
  app = await launch();
  // Restored pinned cards can load before the office. firstWindow() can return the
  // card we close below; later commands must target the office, not that closed page.
  const officePage = () => app.windows().find((p) => p.url().endsWith('/index.html'));
  await expect.poll(() => !!officePage(), { timeout: 15_000 }).toBe(true);
  const restarted = officePage();
  await restarted.waitForFunction(() => !!window.office);
  await expect.poll(() => cardsCount(), { timeout: 15_000 }).toBe(1);
  const back = app.windows().find((p) => p.url().endsWith('#card'));
  await back.locator('.inspector-card').waitFor();
  assert.deepEqual(await bounds(back), pinnedAt, 'a pinned card reopens where it was');
  await expect(back.locator('.card-head .card-pin')).toHaveAttribute('data-pin', 'pinned');
  // Brought back without the focus, beside the big office the start showed on this Space: a press
  // into its text box activates the app as for a card just opened, so the keys reach it.
  if (process.platform === 'darwin') {
    await app.evaluate(({ app }) => {
      globalThis.cardAppFocusCalls = 0;
      const focus = app.focus.bind(app);
      app.focus = (...args) => {
        globalThis.cardAppFocusCalls++;
        return focus(...args);
      };
    });
    assert.equal(await (await app.browserWindow(restarted)).evaluate((w) => w.isVisible()), true);
    await back.evaluate(() => window.office.card('focus'));
    assert.ok((await appFocusCalls()) > 0, 'a restored card activates the app when pressed');
    await back.waitForFunction(() => document.hasFocus());
  }
  // Closed by the person, it stays closed on the next start.
  await back.evaluate(() => window.office.card('close')).catch(() => {});
  await expect.poll(() => back.isClosed()).toBe(true);
  const [dock2] = await Promise.all([
    app.waitForEvent('window'),
    restarted.evaluate(() => window.office.window('mini')),
  ]);
  await dock2.waitForFunction(() => !!window.office);
  const [restored] = await Promise.all([
    app.waitForEvent('window'),
    dock2.evaluate(() =>
      window.office.card(
        'open',
        { id: 'codex:codex-test' },
        { x: 1100, y: 800, width: 100, height: 50 },
      ),
    ),
  ]);
  await restored.locator('.inspector-card').waitFor();
  const restoredBounds = await bounds(restored);
  assert.deepEqual(
    { x: restoredBounds.x, y: restoredBounds.y },
    { x: remembered.x, y: remembered.y },
  );
  await expect(restored.getByRole('button', { name: '위치 기억', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(restored.locator('.card-head .card-pin')).toHaveAttribute('aria-pressed', 'false');
  await restored.getByRole('button', { name: '위치 기억', exact: true }).click();
  await restored.evaluate(() => window.office.card('close'));
  await dock2.evaluate(() =>
    window.office.card(
      'open',
      { id: 'claude:claude-test' },
      { x: 1100, y: 800, width: 100, height: 50 },
    ),
  );
  await restored.locator('.inspector-card').waitFor();
  const anchored = await bounds(restored);
  assert.notDeepEqual({ x: anchored.x, y: anchored.y }, { x: remembered.x, y: remembered.y });
  console.log(
    JSON.stringify({
      ok: true,
      independentCards: true,
      pinnedReuse: true,
      blurIsolation: true,
      draftIsolation: true,
      positionRestart: true,
      pinnedRestore: true,
      restoredFocus: true,
      positionOff: true,
      ipcIsolation: true,
      bookmarkFocus: true,
      uniquePinnedTarget: true,
    }),
  );
} finally {
  if (app) await app.close();
  await rm(temp, { recursive: true, force: true });
}
