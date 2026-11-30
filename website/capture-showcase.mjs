// Capture native renderer surfaces against an in-memory desktop bridge. No collector, PTY or agent is started.
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { demoSnapshot } from '../src/lib/demo.ts';
import { setLocale } from '../src/shared/i18n/index.ts';

const base = process.argv[2] || 'http://127.0.0.1:5173';
const out = '.local/showcase';
const browser = await chromium.launch(process.env.SHOWCASE_CHROME ? { channel: 'chrome' } : {});
await mkdir(out, { recursive: true });
try {
  for (const lang of ['en', 'ko']) {
    const ko = lang === 'ko';
    setLocale(lang);
    const ctx = await browser.newContext({
      locale: ko ? 'ko-KR' : 'en-US',
      deviceScaleFactor: 2,
      reducedMotion: 'reduce',
    });
    await ctx.route('**/api/**', (route) => route.abort());
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.error(e.message));
    await p.setViewportSize({ width: 1160, height: 430 });
    const save = async (name, locator = p) => {
      await p.evaluate(() => document.fonts.ready);
      await locator.screenshot({
        path: out + '/' + name + '-' + lang + '.png',
        omitBackground: true,
        animations: 'disabled',
      });
    };
    for (const [name, hash] of Object.entries({
      flag: 'floor',
      row: 'row',
      tiny: 'floor&tiny',
      pet: 'pet',
    })) {
      await p.goto(base + '/?demo&lang=' + lang + '&shot=' + name + '#mini=' + hash);
      const dock = p.locator(name === 'pet' ? '.desk-pet' : '.desk-row');
      await dock.waitFor();
      if (name !== 'pet') await p.locator('[data-station-id]').first().waitFor();
      await save(name, name === 'pet' ? p : dock);
    }
    const snap = demoSnapshot();
    const s = snap.sessions[0];
    s.title = ko ? '검색창 키보드 탐색' : 'Search palette keyboard navigation';
    s.alias = ko ? '코코' : 'Coco';
    const lines = ko
      ? [
          '검색창에서 방향키로 결과를 고를 수 있게 해줘.',
          '방향키로 선택하고 Enter로 열 수 있게 연결했어요.',
          '키보드 테스트 6개가 통과했어요. Escape를 누르면 에디터로 돌아가요.',
        ]
      : [
          'Let me choose a search result with the arrow keys.',
          'Arrow keys move the selection. Enter opens the result.',
          'All six keyboard tests pass. Escape returns focus to the editor.',
        ];
    s.events = ['user', 'assistant', 'assistant'].map((kind, i) => ({
      id: 'sample-' + i,
      at: Date.now() - (3 - i) * 20000,
      kind,
      phase: i === 1 ? 'commentary' : i === 2 ? 'final' : undefined,
      text: lines[i],
      sourceRef: 'demo',
    }));
    s.action = lines[2];
    s.branch = 'feat/keyboard-nav';
    s.artifacts = [];
    snap.preferences.locale = lang;
    snap.notices = [];
    await p.setViewportSize({ width: 472, height: 600 });
    await p.addInitScript(
      ({ snap }) => {
        const clone = () => structuredClone(snap);
        window.office = {
          snapshot: async () => clone(),
          visit: async () => clone(),
          preferences: async () => clone(),
          notices: async () => clone(),
          readReplies: async () => clone(),
          detail: async (id) => clone().sessions.find((s) => s.id === id),
          artifacts: async () => [],
          subscribe: () => () => {},
          onCard: (cb) => {
            setTimeout(() => cb({ id: 'demo:0', conversation: true }), 15);
            return () => {};
          },
          card: async () => {},
          send: async () => ({ status: 'sent', message: 'Sample' }),
          terminalSend: async () => true,
          terminals: async (ids) =>
            Object.fromEntries(
              ids.map((id) => [id, { kind: 'tmux', status: 'idle', canSend: true }]),
            ),
        };
      },
      { snap },
    );
    await p.goto(base + '/?lang=' + lang + '#card');
    const input = p.locator('.terminal-send-chat textarea');
    await input.waitFor();
    await save('chat');
    await input.fill(
      ko ? '좋아. 검색 결과가 없을 때도 확인해 줘.' : 'Great. Please check the empty state too.',
    );
    await save('reply');
    await p.close();

    const term = await ctx.newPage();
    await term.setViewportSize({ width: 900, height: 430 });
    const labels = ko
      ? ['키보드 탐색', '릴리스 점검', '문서 검색']
      : ['Keyboard navigation', 'Release checks', 'Docs search'];
    const comments = ko
      ? [
          '검색창의 키보드 탐색을 확인했어요.',
          '빌드와 테스트를 마쳤어요.',
          '찾기 창에 단축키를 연결하고 있어요.',
        ]
      : [
          'Keyboard navigation is ready.',
          'Build and tests are complete.',
          'Wiring shortcuts into document search.',
        ];
    await term.addInitScript(
      ({ labels, comments, lang }) => {
        const now = Date.now();
        const rows = labels.map((name, i) => ({
          id: 'demo-' + i,
          program: i === 1 ? 'codex' : 'claude',
          cwd: '/work/' + (i === 2 ? 'docs' : 'studio'),
          project: { key: i === 2 ? 'docs' : 'studio', name: i === 2 ? 'docs' : 'studio' },
          startedAt: now - (i + 1) * 60000,
          pid: 4100 + i,
          rss: (85 + i * 23) * 1048576,
          attached: i === 0 ? 1 : 0,
          windowOpen: i === 0,
          output: 10,
          agents: [
            {
              id: 's' + i,
              name,
              title: name,
              provider: i === 1 ? 'codex' : 'claude',
              said: comments[i],
            },
          ],
        }));
        const screens = [
          [
            'studio  /  feat/keyboard-nav',
            '',
            '❯ npm test -- keyboard',
            '',
            '  ✓ ArrowDown selects the next result',
            '  ✓ Enter opens the focused item',
            '  ✓ Escape returns focus to the editor',
            '',
            '  6 passed   ·   0 failed',
          ],
          [
            'studio  /  release',
            '',
            '❯ npm run build',
            '',
            '  ✓ Type checking',
            '  ✓ Renderer bundle',
            '  ✓ Desktop bundle',
            '',
            '  Build complete. Ready for review.',
          ],
        ].map((lines) =>
          lines
            .map(
              (line, i) =>
                (i === 0 ? '\x1b[38;5;215m' : line.includes('✓') ? '\x1b[38;5;115m' : '') +
                line +
                '\x1b[0m',
            )
            .join('\r\n'),
        );
        const noop = () => () => {};
        window.office = {
          snapshot: async () => ({ preferences: { locale: lang } }),
          subscribe: noop,
          termManager: {
            list: async () => ({
              supported: true,
              hidden: false,
              preview: 'message',
              daemon: { pid: 90, startedAt: now, rss: 42000000, live: 3, sessions: 3 },
              sessions: rows,
            }),
            selected: async () => rows[0].id,
            select: async (id) => ({
              session: id,
              cwd: '/work/studio',
              title: labels[Number(id.slice(-1))],
            }),
            preview: async () => ({}),
            onSelect: noop,
            act: async () => true,
          },
          term: {
            command: async (c) =>
              c.type === 'attach'
                ? {
                    viewId: 'sample-' + c.session,
                    restore: screens[Number(c.session.slice(-1))] || screens[0],
                    cols: 72,
                    rows: 16,
                  }
                : undefined,
            input: () => {},
            onData: noop,
            onExit: noop,
            onLost: noop,
            onResync: noop,
            window: async () => false,
          },
        };
      },
      { labels, comments, lang },
    );
    await term.goto(base + '/?lang=' + lang + '#terms');
    for (const [i, name] of ['terminal', 'release'].entries()) {
      await term
        .locator('[data-term-session="demo-' + i + '"] button')
        .first()
        .click();
      await term.waitForFunction(
        (token) => document.querySelector('.xterm-rows')?.textContent.includes(token),
        i ? 'Ready for review' : '6 passed',
      );
      await term.evaluate(() => document.fonts.ready);
      await term.screenshot({
        path: out + '/' + name + '-' + lang + '.png',
        animations: 'disabled',
      });
    }
    await ctx.close();
    console.log('Captured', lang);
  }
} finally {
  await browser.close();
}
