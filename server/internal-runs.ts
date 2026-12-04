import { realpathSync } from 'node:fs';
import path from 'node:path';

/**
 * Folders where the app itself runs agent CLIs (the session brief summarizer, #462). Sessions
 * whose working directory is inside one are the app's own runs, never colleagues: the shared
 * collection core drops them for every provider, even if a CLI wrote a transcript anyway.
 */
export const BRIEF_RUNNER_DIR = 'brief-runner';
export const internalRunDirs = (dataDir: string): string[] => {
  const dir = path.resolve(dataDir, BRIEF_RUNNER_DIR);
  const dirs = new Set([dir]);
  // A CLI records its real working directory (`/private/var/…` for `/var/…` on macOS): match it
  // too when the folder (or its parent, before the first run) resolves elsewhere.
  for (const candidate of [dir, path.dirname(dir)]) {
    try {
      const real = realpathSync(candidate);
      dirs.add(candidate === dir ? real : path.join(real, BRIEF_RUNNER_DIR));
    } catch {
      /* not created yet */
    }
  }
  return [...dirs];
};
const fold = (p: string) =>
  (process.platform === 'win32' || process.platform === 'darwin' ? p.toLowerCase() : p).replace(
    /[\\/]+$/,
    '',
  );
/** Whether `cwd` is one of `dirs` or inside one (separator-aware: `brief-runner2` is not). */
export function isInternalRun(cwd: string | null | undefined, dirs: readonly string[]): boolean {
  if (!cwd || !dirs.length) return false;
  const at = fold(path.resolve(cwd));
  return dirs.some((d) => {
    const dir = fold(d);
    return at === dir || at.startsWith(`${dir}/`) || at.startsWith(`${dir}\\`);
  });
}
