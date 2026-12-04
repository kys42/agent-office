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
  assets: z
    .array(
      z.object({ name: z.string(), state: z.string(), id: z.number().int().positive().optional() }),
    )
    .optional(),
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
    const releases = z
      .array(release)
      .parse(mac ? body : [body])
      .flatMap((item) => {
        const version = valid(item.tag_name);
        return version && !item.draft && (!(item.prerelease || prerelease(version)) || mac?.preview)
          ? [{ item, version }]
          : [];
      })
      .sort((a, b) => rcompare(a.version, b.version));
    for (const { item, version } of releases) {
      let newer = gt(version, current);
      if (!mac) {
        if (newer)
          return {
            version,
            url: `https://github.com/${repository}/releases/tag/${encodeURIComponent(item.tag_name)}`,
          };
        continue;
      }
      const core = [major(version), minor(version), patch(version)].join('.');
      if (mac.preview && core === [major(current), minor(current), patch(current)].join('.')) {
        newer = Date.parse(item.published_at ?? '') > Date.parse(mac.builtAt ?? '');
      }
      if (!newer) continue;
      const assets = (item.assets ?? []).filter((a) => a.state === 'uploaded');
      const matches = assets.flatMap((a) => {
        const parts =
          /^Agent-(?:Branch-)?Office-([\w.-]+)-macOS-(arm64|x64)-([a-f0-9]{7,40})\.dmg$/.exec(
            a.name,
          );
        // Historic preview tags add their preview number to an unchanged package version.
        return parts &&
          parts[2] === mac.arch &&
          (parts[1] === version || (mac.preview && item.prerelease && parts[1] === core))
          ? [{ name: a.name, hash: parts[3], packageVersion: parts[1] }]
          : [];
      });
      if (matches.length !== 1) continue;
      const dmg = matches[0];
      if (mac.commit?.startsWith(dmg.hash)) continue;
      if (!mac.preview) {
        const manifest = assets.filter((a) => a.name === dmg.name.replace(/\.dmg$/, '.json'));
        if (manifest.length !== 1 || !manifest[0].id) continue;
        const result = await request(
          `https://api.github.com/repos/${repository}/releases/assets/${manifest[0].id}`,
          {
            headers: { Accept: 'application/octet-stream' },
            credentials: 'omit',
            signal: AbortSignal.timeout(8000),
          },
        );
        if (!result.ok) continue;
        const info = await result.json().catch(() => null);
        if (
          info?.channel !== 'signed' ||
          info.signing !== 'developer-id' ||
          info.notarized !== true ||
          info.platform !== 'darwin' ||
          info.arch !== mac.arch ||
          info.version !== dmg.packageVersion ||
          !/^[a-f0-9]{40}$/.test(info.sourceCommit ?? '') ||
          !info.sourceCommit.startsWith(dmg.hash) ||
          info.dmg?.file !== dmg.name ||
          !/^[a-f0-9]{64}$/.test(info.dmg.sha256 ?? '')
        )
          continue;
      }
      return {
        version,
        url: `https://github.com/${repository}/releases/download/${encodeURIComponent(item.tag_name)}/${encodeURIComponent(dmg.name)}`,
      };
    }
    return null;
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
