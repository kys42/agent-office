import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  ACCENT_CHOICES,
  ACCENT_PALETTES,
  DEFAULT_ACCENT,
  accentColor,
  accentStylesheet,
  accentTokens,
  contrastRatio,
} from '../src/shared/accent';

const styles = path.join(import.meta.dirname, '..', 'src', 'styles');
const tokens = readFileSync(path.join(styles, 'tokens.css'), 'utf8');
const native = readFileSync(path.join(styles, 'native.css'), 'utf8');
const accentCss = readFileSync(path.join(styles, 'accent.css'), 'utf8');

/** The chrome surfaces accent text sits on, per appearance (tokens.css). */
const SURFACES = {
  light: ['#ffffff', '#f5f5f7', '#f2f2f5'],
  dark: ['#1c1c1e', '#232325', '#2b2b2e'],
} as const;

/** `rgba(r, g, b, a)` over a solid surface, as the eye sees a soft accent chip. */
function over(rgba: string, surface: string) {
  const [r, g, b, a] = rgba.match(/[\d.]+/g)!.map(Number);
  const base = [1, 3, 5].map((i) => parseInt(surface.slice(i, i + 2), 16));
  return `#${[r, g, b]
    .map((c, i) => Math.round(c * a + base[i] * (1 - a)))
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`;
}

test('a missing or unknown choice is blue, the look from before', () => {
  assert.equal(accentColor(undefined), DEFAULT_ACCENT);
  assert.equal(accentColor({}), 'blue');
  assert.equal(accentColor({ accentColor: 'chartreuse' as never }), 'blue');
  assert.equal(accentColor({ accentColor: 'green' }), 'green');
});

test('blue is exactly the tokens.css / dock-mode accent, so the default changes nothing', () => {
  const read = (css: string, at: RegExp) => {
    const from = css.search(at);
    assert.ok(from >= 0, `${at} is there`);
    const block = css.slice(from, css.indexOf('}', from));
    return Object.fromEntries(
      [...block.matchAll(/(--accent[\w-]*)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
    );
  };
  const light = read(tokens, /^:root \{/m);
  const dark = read(tokens, /^@media \(prefers-color-scheme: dark\)/m);
  const dock = read(native, /^body\.dock-mode \{/m);
  assert.deepEqual(accentTokens(ACCENT_PALETTES.blue.light, 'light'), light);
  assert.deepEqual(accentTokens(ACCENT_PALETTES.blue.dark, 'dark'), dark);
  assert.deepEqual(accentTokens(ACCENT_PALETTES.blue.dark, 'dark'), dock);
});

for (const id of ACCENT_CHOICES.filter((c) => c !== DEFAULT_ACCENT)) {
  for (const mode of ['light', 'dark'] as const) {
    const tone = ACCENT_PALETTES[id][mode];
    const t = accentTokens(tone, mode);
    test(`${id} ${mode}: bubble and button text reads at 4.5:1 (WCAG AA)`, () => {
      for (const fill of [tone.accent, tone.accent2]) {
        const r = contrastRatio(tone.ink, fill);
        assert.ok(r >= 4.5, `${id} ${mode} ink on ${fill}: ${r.toFixed(2)}`);
      }
    });
    test(`${id} ${mode}: accent text and links read at 4.5:1 on the chrome surfaces`, () => {
      for (const surface of SURFACES[mode]) {
        for (const [name, bg] of [
          ['surface', surface],
          ['soft chip', over(t['--accent-soft'], surface)],
        ]) {
          const r = contrastRatio(tone.accent, bg);
          assert.ok(r >= 4.5, `${id} ${mode} accent on ${name} ${bg}: ${r.toFixed(2)}`);
        }
      }
    });
    test(`${id} ${mode}: the stronger step is stronger`, () => {
      const base = SURFACES[mode][1];
      assert.ok(contrastRatio(tone.accent2, base) > contrastRatio(tone.accent, base));
    });
  }
}

test('the stylesheet covers every non-default accent in light, dark and the dock HUD', () => {
  const css = accentStylesheet();
  assert.ok(!css.includes(`data-accent='blue'`), 'blue stays in tokens.css');
  const [lightPart, darkPart] = css.split('@media (prefers-color-scheme: dark)');
  for (const id of ACCENT_CHOICES.filter((c) => c !== DEFAULT_ACCENT)) {
    const { light, dark } = ACCENT_PALETTES[id];
    assert.ok(lightPart.includes(`:root[data-accent='${id}']{--accent:${light.accent};`), id);
    assert.ok(
      lightPart.includes(`:root[data-accent='${id}'] body.dock-mode{--accent:${dark.accent};`),
      `${id} dock`,
    );
    assert.ok(darkPart.includes(`:root[data-accent='${id}']{--accent:${dark.accent};`), id);
  }
});

test('styles/accent.css is exactly the generated palettes (a file: the mobile CSP)', () => {
  const squash = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, '');
  assert.equal(squash(accentCss), squash(accentStylesheet()));
});

test('nothing paints white text straight onto the accent; it uses --accent-ink', () => {
  const offenders: string[] = [];
  for (const file of [
    'native.css',
    'dock.css',
    'pages.css',
    'shell.css',
    'office.css',
    'panel.css',
    'ux.css',
  ]) {
    const css = readFileSync(path.join(styles, file), 'utf8');
    for (const rule of css.split('}')) {
      if (
        /background(-color)?:\s*var\(--accent(-2)?\)/.test(rule) &&
        /(^|[^-])color:\s*(#fff\b|#ffffff|white)/.test(rule)
      )
        offenders.push(`${file}: ${rule.trim().split('{')[0].trim()}`);
    }
  }
  assert.deepEqual(offenders, []);
});
