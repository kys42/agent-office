import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ACCENT_CHOICES, ACCENT_PALETTES, contrastRatio } from '../src/shared/accent';
import {
  DEFAULT_TERM_THEME,
  TERM_PALETTES,
  TERM_THEME_CHOICES,
  TERM_THEME_IDS,
  resolveTermTheme,
  termThemeChoice,
  termThemeStylesheet,
  termThemeTokens,
} from '../src/shared/term-theme';

const styles = path.join(import.meta.dirname, '..', 'src', 'styles');
const css = readFileSync(path.join(styles, 'term-theme.css'), 'utf8');
const mini = readFileSync(path.join(styles, 'mini-shell.css'), 'utf8');

const ANSI = ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan'] as const;
const solid = (v: string) => /^#[0-9a-f]{6}$/i.test(v);

test('the default is the dark terminal, now with dark chrome around it', () => {
  assert.equal(DEFAULT_TERM_THEME, 'dark');
  assert.equal(termThemeChoice(null), 'dark');
  assert.equal(termThemeChoice('neon'), 'dark');
  assert.equal(termThemeChoice('solarized-light'), 'solarized-light');
  const dark = TERM_PALETTES.dark;
  // The terminal itself looks as before (TermChrome's old theme, xterm's own ANSI colours).
  assert.equal(dark.xterm.background, '#1c1c1e');
  assert.equal(dark.xterm.foreground, '#e5e5ea');
  assert.equal(dark.xterm.cursor, '#e5e5ea');
  assert.equal(dark.xterm.red, '#cc0000');
  assert.equal(dark.tone, 'dark');
});

test('system follows the appearance; a named palette ignores it', () => {
  assert.equal(resolveTermTheme('system', true), 'dark');
  assert.equal(resolveTermTheme('system', false), 'light');
  for (const id of TERM_THEME_IDS) {
    assert.equal(resolveTermTheme(id, true), id);
    assert.equal(resolveTermTheme(id, false), id);
  }
  assert.deepEqual(TERM_THEME_CHOICES, ['system', ...TERM_THEME_IDS]);
});

for (const id of TERM_THEME_IDS) {
  const p = TERM_PALETTES[id];
  const x = p.xterm;
  const c = p.chrome;
  test(`${id}: every colour is complete and solid where it is read as text`, () => {
    for (const [k, v] of Object.entries(x))
      if (k !== 'selectionBackground') assert.ok(solid(v), `${id} ${k} ${v}`);
    for (const [k, v] of Object.entries(c)) assert.ok(solid(v), `${id} chrome ${k} ${v}`);
  });
  test(`${id}: terminal text reads at 4.5:1 and new palettes' ANSI colours at 3:1`, () => {
    const fg = contrastRatio(x.foreground, x.background);
    assert.ok(fg >= 4.5, `${id} foreground: ${fg.toFixed(2)}`);
    assert.ok(contrastRatio(x.cursor, x.background) >= 3, `${id} cursor`);
    // `dark` keeps xterm's own ANSI colours from before (its red is 2.9:1); new palettes clear 3:1.
    if (id === 'dark') return;
    for (const name of ANSI) {
      const r = contrastRatio(x[name], x.background);
      assert.ok(r >= 3, `${id} ${name} ${x[name]}: ${r.toFixed(2)}`);
    }
  });
  test(`${id}: the chrome's text reads at 4.5:1 on its panels, in order`, () => {
    for (const surface of [c.bg0, c.bg1, c.bg2, c.pop, x.background]) {
      for (const [name, v] of [
        ['text', c.text],
        ['text-2', c.text2],
        ['text-3', c.text3],
      ]) {
        const r = contrastRatio(v, surface);
        assert.ok(r >= 4.5, `${id} ${name} on ${surface}: ${r.toFixed(2)}`);
      }
    }
    const on = c.bg1;
    const [t1, t2, t3, t4] = [c.text, c.text2, c.text3, c.text4].map((v) => contrastRatio(v, on));
    assert.ok(t1 > t2 && t2 > t3 && t3 > t4, `${id} order`);
  });
  test(`${id}: the panel matches the terminal's tone`, () => {
    const darkTerm =
      contrastRatio(x.background, '#000000') < contrastRatio(x.background, '#ffffff');
    assert.equal(p.tone, darkTerm ? 'dark' : 'light');
    const darkPanel = contrastRatio(c.bg1, '#000000') < contrastRatio(c.bg1, '#ffffff');
    assert.equal(darkPanel, darkTerm, `${id} panel and terminal are both ${p.tone}`);
  });
  test(`${id}: every accent's ${p.tone} tone stands out on the panel (3:1)`, () => {
    for (const accent of ACCENT_CHOICES) {
      const tone = ACCENT_PALETTES[accent][p.tone];
      const r = contrastRatio(tone.accent, c.bg1);
      assert.ok(r >= 3, `${id} ${accent} on ${c.bg1}: ${r.toFixed(2)}`);
    }
  });
}

test('styles/term-theme.css is exactly the generated palettes', () => {
  const squash = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, '');
  assert.equal(squash(css), squash(termThemeStylesheet()));
});

test('the stylesheet scopes palettes to terminal windows and gives the accent their tone', () => {
  const sheet = termThemeStylesheet();
  for (const rule of sheet.trim().split('\n'))
    assert.ok(rule.split('{')[0].endsWith(' body.shell-mode'), `scoped: ${rule.slice(0, 60)}`);
  for (const id of TERM_THEME_IDS)
    assert.ok(
      sheet.includes(`--term-bg:${termThemeTokens(TERM_PALETTES[id])['--term-bg']};`),
      `${id} background`,
    );
  // Blue has no data-accent; a dark terminal on a light Mac still gets blue's dark tone.
  assert.ok(
    sheet.includes(
      `:root[data-term-tone='dark']:not([data-accent]) body.shell-mode{--accent:${ACCENT_PALETTES.blue.dark.accent};`,
    ),
  );
  assert.ok(
    sheet.includes(
      `:root[data-term-tone='light'][data-accent='green'] body.shell-mode{--accent:${ACCENT_PALETTES.green.light.accent};`,
    ),
  );
});

test('the terminal windows take their colours from the theme, not fixed dark values', () => {
  const fixed = [...mini.matchAll(/^\s*(?:background|color|border(?:-\w+)?):[^;]*;/gm)]
    .map((m) => m[0].trim())
    .filter((d) => /#[0-9a-f]{3,8}\b|rgba?\(/i.test(d) && !d.includes('var(--'));
  // The busy dot (status green) and the ⌘= note's dim veil are the same in every theme.
  assert.deepEqual(fixed, ['color: #e5e5ea;', 'background: #000a;', 'background: #34c759;']);
});
