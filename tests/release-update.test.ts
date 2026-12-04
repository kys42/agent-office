import assert from 'node:assert/strict';
import test from 'node:test';
import { startupRelease } from '../desktop/release-update.js';
import { wantsReleaseCheck } from '../src/shared/release-check.js';

const published = { tag_name: 'v0.10.0', draft: false, prerelease: false };
const on = () => ({});
test('startup checks once and compares numeric versions; only opens the official release URL', async () => {
  let calls = 0;
  const check = startupRelease('0.9.9', on, async () => {
    calls++;
    return Response.json({ ...published, html_url: 'https://example.invalid/' });
  });
  const [first, second] = await Promise.all([check(), check()]);
  assert.deepEqual(first, {
    version: '0.10.0',
    url: 'https://github.com/kys42/agent-branch-office/releases/tag/v0.10.0',
  });
  assert.deepEqual(second, first);
  assert.equal(calls, 1);
});
test('same, older, invalid, prerelease and unpublished versions do not notify', async () => {
  for (const override of [
    { tag_name: '0.9.9' },
    { tag_name: '0.8.2' },
    { tag_name: 'latest' },
    { tag_name: 'v1.0.0-beta.1' },
    { prerelease: true },
    { draft: true },
  ]) {
    assert.equal(
      await startupRelease('0.9.9', on, async () => Response.json({ ...published, ...override }))(),
      null,
    );
  }
});
test('first release absent, API rate limit, offline and bad JSON stay quiet', async () => {
  for (const request of [
    async () => new Response(null, { status: 404 }),
    async () => new Response(null, { status: 403 }),
    async () => {
      throw Error('offline');
    },
    async () => new Response('not json'),
  ]) {
    assert.equal(await startupRelease('0.1.0', on, request)(), null);
  }
});
test('the setting off, or preferences not known yet, makes no request at all', async () => {
  let calls = 0;
  let prefs: { startupUpdateCheck?: boolean } | undefined;
  let unreadable = false;
  const check = startupRelease(
    '0.9.9',
    async () => {
      if (unreadable) throw Error('collector down');
      return prefs;
    },
    async () => {
      calls++;
      return Response.json(published);
    },
  );
  // Before the collector answers, then with the toggle off, then unreadable: never the network.
  assert.equal(await check(), null);
  prefs = { startupUpdateCheck: false };
  assert.equal(await check(), null);
  assert.equal(await check(), null);
  unreadable = true;
  assert.equal(await check(), null);
  assert.equal(calls, 0);
  // Missing means on (the default), and turning it on later still checks once.
  unreadable = false;
  prefs = {};
  assert.equal((await check())?.version, '0.10.0');
  prefs = { startupUpdateCheck: true };
  await check();
  assert.equal(calls, 1);
  // Off again hides the answer it already has.
  prefs = { startupUpdateCheck: false };
  assert.equal(await check(), null);
});
test('the renderer and main read the setting the same way', () => {
  assert.equal(wantsReleaseCheck(undefined), false);
  assert.equal(wantsReleaseCheck(null), false);
  assert.equal(wantsReleaseCheck({}), true);
  assert.equal(wantsReleaseCheck({ startupUpdateCheck: true }), true);
  assert.equal(wantsReleaseCheck({ startupUpdateCheck: false }), false);
});

test('Mac previews find a newer same-version DMG for this architecture and skip the installed build', async () => {
  const dmg = 'Agent-Office-0.1.0-macOS-arm64-a32ca77.dmg';
  const result = {
    ...published,
    tag_name: 'v0.1.0-preview.1',
    prerelease: true,
    published_at: '2026-11-30T16:09:52Z',
    assets: [{ name: dmg, state: 'uploaded' }],
  };
  const mac = { arch: 'arm64', preview: true, builtAt: '2026-11-15T10:00:00Z', commit: 'abcdef0' };
  const fetchRelease = async () => Response.json([result]);
  assert.equal(
    (await startupRelease('0.1.0', on, fetchRelease, mac)())?.url,
    'https://github.com/kys42/agent-branch-office/releases/download/v0.1.0-preview.1/' + dmg,
  );
  for (const change of [
    { arch: 'x64' },
    { preview: false },
    { commit: 'a32ca77' },
    { builtAt: '2026-12-01T00:00:00Z' },
  ])
    assert.equal(await startupRelease('0.1.0', on, fetchRelease, { ...mac, ...change })(), null);
});

test('signed Mac checks match the exact package and signed manifest, rejecting ambiguity', async () => {
  const old = 'Agent-Branch-Office-1.0.0-macOS-arm64-aaaaaaa.dmg';
  const name = old.replace('1.0.0', '1.1.0');
  const asset = (name: string) => ({ name, state: 'uploaded', id: 42 });
  const assets = [asset(old), asset(name), asset(name.replace('.dmg', '.json'))];
  const info = {
    channel: 'signed',
    signing: 'developer-id',
    notarized: true,
    platform: 'darwin',
    arch: 'arm64',
    version: '1.1.0',
    sourceCommit: 'a'.repeat(40),
    dmg: { file: name, sha256: 'b'.repeat(64) },
  };
  const request: typeof fetch = async (url) =>
    Response.json(
      String(url).includes('/assets/') ? info : [{ ...published, tag_name: 'v1.1.0', assets }],
    );
  const check = startupRelease('1.0.0', on, request, {
    arch: 'arm64',
    preview: false,
    builtAt: null,
    commit: null,
  });
  assert.ok((await check(true))?.url.endsWith(name));
  info.notarized = false;
  assert.equal(await check(true), null);
  info.notarized = true;
  assets.push(asset(name.replace('aaaaaaa', 'bbbbbbb')));
  assert.equal(await check(true), null);
});
