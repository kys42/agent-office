import { gt, major, minor, patch, prerelease, rcompare, valid } from 'semver';
import { z } from 'zod';
import { wantsReleaseCheck } from '../src/shared/release-check.js';
import type { Preferences } from '../src/shared/types.js';

const repository = 'kys42/agent-branch-office';
const release = z.object({
  draft: z.boolean(),
  prerelease: z.boolean(),
  tag_name: z.string().max(128),
  published_at: z.string().nullable().optional(),
  assets: z.array(z.object({ name: z.string(), state: z.string() })).optional(),
});

type MacBuild = { arch: string; preview: boolean; commit: string | null; builtAt: string | null };
type Update = { version: string; url: string };
export function startupRelease(
  current: string,
  preferences: () =>
    | Pick<Preferences, 'startupUpdateCheck'>
    | null
    | undefined
    | Promise<Pick<Preferences, 'startupUpdateCheck'> | null | undefined>,
  request: typeof fetch = fetch,
  mac?: MacBuild,
) {
  let pending: Promise<Update | null> | undefined;
  let cached: { at: number; value: Update | null } | undefined;
  async function check(): Promise<Update | null> {
    if (!valid(current)) return null;
    const endpoint = mac ? 'releases?per_page=100' : 'releases/latest';
    const response = await request(`https://api.github.com/repos/${repository}/${endpoint}`, {
      headers: { Accept: 'application/vnd.github+json' },
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw Error('Release check failed');
    const body = await response.json();
    const candidates: Update[] = [];
    for (const item of z.array(release).parse(mac ? body : [body])) {
      const version = valid(item.tag_name);
      if (!version || item.draft || ((item.prerelease || prerelease(version)) && !mac?.preview))
        continue;
      let url = `https://github.com/${repository}/releases/tag/${encodeURIComponent(item.tag_name)}`;
      let newer = gt(version, current);
      if (mac) {
        const dmg = item.assets?.find(
          (a) =>
            a.state === 'uploaded' &&
            /^Agent-(Branch-)?Office-[\w.-]+-macOS-(arm64|x64)-[a-f0-9]{7,40}\.dmg$/.test(a.name) &&
            a.name.includes('-macOS-' + mac.arch + '-'),
        );
        if (!dmg) continue;
        const hash = dmg.name.split('-').at(-1)!.slice(0, -4);
        if (mac.commit?.startsWith(hash)) continue;
        if (
          mac.preview &&
          major(version) === major(current) &&
          minor(version) === minor(current) &&
          patch(version) === patch(current)
        ) {
          newer = Date.parse(item.published_at ?? '') > Date.parse(mac.builtAt ?? '');
        }
        url = `https://github.com/${repository}/releases/download/${encodeURIComponent(item.tag_name)}/${encodeURIComponent(dmg.name)}`;
      }
      if (newer) candidates.push({ version, url });
    }
    return candidates.sort((a, b) => rcompare(a.version, b.version))[0] ?? null;
  }
  return async (manual = false) => {
    try {
      if (!manual && !wantsReleaseCheck(await preferences())) return null;
      if (!manual && cached && Date.now() - cached.at < 3600000) return cached.value;
      pending ??= check()
        .then((value) => {
          cached = { value, at: Date.now() };
          return value;
        })
        .finally(() => {
          pending = undefined;
        });
      return await pending;
    } catch (e) {
      if (manual) throw e;
      return null;
    }
  };
}
