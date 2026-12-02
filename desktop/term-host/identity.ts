import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import type { DaemonIdentity, FileIdentity } from './protocol.js';

/**
 * Telling a terminal host daemon left behind by an earlier install (#458). The daemon outlives
 * the app on purpose, so after an update the new app may find one still running the old binary
 * (even from a bundle macOS moved aside). macOS ties folder permissions (Documents, Desktop,
 * Downloads, iCloud) to the code signature of that binary: sessions such a daemon starts there
 * can fail to read their own folder. The daemon reports who it is (`DaemonIdentity`, optional
 * fields within protocol 2) and the app compares that with what it would start now.
 */

/** A file's identity now (null: there is none): replaced in place, it has another inode. */
export function fileIdentity(file: string): FileIdentity | null {
  try {
    const s = statSync(file);
    return { ino: s.ino, size: s.size, mtimeMs: Math.round(s.mtimeMs) };
  } catch {
    return null;
  }
}

/** A short hash of a script's content (undefined when it cannot be read). */
export function scriptBuild(file: string | undefined): string | undefined {
  if (!file) return undefined;
  try {
    return createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 16);
  } catch {
    return undefined;
  }
}

/** The path with links resolved, or as given when it cannot be (it may be gone). */
export function realPath(file: string): string {
  try {
    return realpathSync(file);
  } catch {
    return file;
  }
}

/** What the daemon says about itself: its binary as it started, its script, the app version. */
export function selfIdentity(execPath: string, script: string | undefined, version?: string) {
  return {
    execPath,
    exec: fileIdentity(execPath),
    ...(scriptBuild(script) && { build: scriptBuild(script) }),
    ...(version && { version }),
  } satisfies DaemonIdentity;
}

/** The daemon this app would start now. */
export interface ExpectedDaemon {
  /** Its executable, links resolved. */
  execPath: string;
  build?: string;
  version?: string;
}

/**
 * Why a running daemon is not the one this app would start:
 * - `unreported`: it says nothing about itself (a build from before #458);
 * - `moved`: it runs another executable than this app's;
 * - `missing`: its executable is gone (the bundle was moved or deleted);
 * - `replaced`: another file is at its executable's path now (the app was reinstalled);
 * - `build`: its script differs from this app's;
 * - `version`: another app version started it.
 */
export type StaleReason = 'unreported' | 'moved' | 'missing' | 'replaced' | 'build' | 'version';

/**
 * Pure: the reasons a daemon is outdated (empty: it is current). `execPath` of both sides
 * should be compared with links resolved; `execNow` is the file at the daemon's executable path
 * now (null: none there).
 */
export function staleReasons(
  reported: DaemonIdentity,
  expected: ExpectedDaemon,
  execNow: FileIdentity | null,
  resolve: (file: string) => string = (file) => file,
): StaleReason[] {
  if (!reported.execPath && !reported.build && !reported.version) return ['unreported'];
  const reasons: StaleReason[] = [];
  if (reported.execPath && resolve(reported.execPath) !== expected.execPath) reasons.push('moved');
  if (reported.execPath && !execNow) reasons.push('missing');
  else if (
    reported.exec &&
    execNow &&
    (reported.exec.ino !== execNow.ino ||
      reported.exec.size !== execNow.size ||
      reported.exec.mtimeMs !== execNow.mtimeMs)
  )
    reasons.push('replaced');
  if (reported.build && expected.build && reported.build !== expected.build) reasons.push('build');
  if (reported.version && expected.version && reported.version !== expected.version)
    reasons.push('version');
  return reasons;
}
