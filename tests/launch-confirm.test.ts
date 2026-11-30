import test from 'node:test';
import assert from 'node:assert/strict';
import { m, setLocale } from '../src/shared/i18n/index.js';
import { clipText, LAUNCH_CONFIRM_LIMITS } from '../src/shared/launch-confirm.js';

const note = (n: number) => `(${n} omitted)`;

test('text within the limits comes back unchanged, trailing space included', () => {
  assert.equal(
    clipText('claude --resume abc  ', { lines: 3, chars: 240 }, note),
    'claude --resume abc  ',
  );
  assert.equal(clipText('a\nb\nc', { lines: 3, chars: 5 }, note), 'a\nb\nc');
  assert.equal(clipText('', { lines: 1, chars: 1 }, note), '');
});

test('a long single line keeps its head and says how many characters were left out', () => {
  const text = 'x'.repeat(1000);
  const out = clipText(text, { lines: 3, chars: 240 }, note);
  assert.equal(out, `${'x'.repeat(240)}…\n(760 omitted)`);
});

test('many lines keep only the first ones, and every dropped character is counted', () => {
  const text = ['--- 참고 대화 ---', 'line 1', 'line 2', 'line 3', 'line 4'].join('\n');
  const out = clipText(text, { lines: 2, chars: 480 }, note);
  const kept = '--- 참고 대화 ---\nline 1';
  assert.equal(out, `${kept}…\n(${Array.from(text).length - Array.from(kept).length} omitted)`);
});

test('characters are code points: an emoji is never split in half', () => {
  const out = clipText('😀😀😀😀', { lines: 1, chars: 2 }, note);
  assert.equal(out, '😀😀…\n(2 omitted)');
});

test('trailing space at the cut is dropped and counted', () => {
  const out = clipText('ab   \ncd', { lines: 1, chars: 100 }, note);
  assert.equal(out, 'ab…\n(6 omitted)');
});

test('a huge pasted prompt stays within a few lines and characters', () => {
  const prompt = Array.from({ length: 400 }, (_, i) => `user: message ${i} `.repeat(8)).join('\n');
  for (const limits of Object.values(LAUNCH_CONFIRM_LIMITS)) {
    const out = clipText(prompt, limits, note);
    const body = out.slice(0, out.lastIndexOf('\n'));
    assert.ok(body.split('\n').length <= limits.lines);
    assert.ok(Array.from(body).length <= limits.chars + 1);
  }
});

test('the omission note reads in both locales', () => {
  setLocale('ko');
  assert.equal(m().launch.omitted(12345), '(12,345자 생략)');
  setLocale('en');
  assert.equal(m().launch.omitted(12345), '(12,345 more characters not shown)');
});
