import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { access, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BriefEngineAdapter, EngineResult, EngineRun } from './engines.js';

/** The outcome of one CLI run, already parsed by its adapter. */
export interface RunOutcome extends EngineResult {
  timedOut: boolean;
}
export type Spawn = (
  command: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; windowsHide: boolean },
) => Pick<ChildProcess, 'stdout' | 'stderr' | 'stdin' | 'on' | 'kill' | 'exitCode'>;

const OUTPUT_CAP = 4 * 1048576;
/**
 * Native binaries first: the npm `codex` launcher is a node script, and an app opened from
 * Finder has no node on its PATH (the same list as desktop/terminals.ts).
 */
const NATIVE: Record<string, string[]> = {
  codex: [
    '/opt/homebrew/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex',
    '/usr/local/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex',
    '/usr/local/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-x64/vendor/x86_64-apple-darwin/bin/codex',
    // The Codex app's own CLI (also what server/quotas.ts reads limits with).
    '/Applications/Codex.app/Contents/Resources/codex-cli/bin/codex',
  ],
};
/** Where the engine's CLI is installed (never runs it to find out). */
export async function findCli(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir(),
  platform: NodeJS.Platform = process.platform,
  /** The usual install folders besides PATH (tests pass none, to stay off this machine's). */
  system: readonly string[] = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'],
  native: readonly string[] = platform === 'win32' ? [] : (NATIVE[name] ?? []),
  arch: string = process.arch,
): Promise<string | null> {
  // Joined with this process's own path rules (the platform it runs on).
  const p = path;
  // A worker thread's env is case-sensitive even on Windows, which spells it `Path`.
  const pathKey =
    platform === 'win32'
      ? (Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH')
      : 'PATH';
  const fromPath = (env[pathKey] ?? '').split(platform === 'win32' ? ';' : ':');
  const dirs = [
    p.join(home, '.local/bin'),
    p.join(home, '.claude/local'),
    ...fromPath,
    ...system,
  ].filter((d) => d && p.isAbsolute(d));
  // Windows: `access` does no PATHEXT lookup, and an npm `.cmd` shim is not a native executable:
  // the package beside the shim holds it (`node_modules/@openai/codex/…/codex.exe`), as the
  // macOS packages do.
  const triple = arch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
  const npmNative = (d: string) =>
    p.join(
      d,
      'node_modules',
      '@openai',
      'codex',
      'node_modules',
      '@openai',
      `codex-win32-${arch === 'arm64' ? 'arm64' : 'x64'}`,
      'vendor',
      triple,
      'bin',
      'codex.exe',
    );
  const candidates =
    platform === 'win32'
      ? dirs.flatMap((d) => [p.join(d, `${name}.exe`), ...(name === 'codex' ? [npmNative(d)] : [])])
      : dirs.map((d) => p.join(d, name));
  for (const file of [...native, ...candidates]) {
    try {
      await access(file, constants.X_OK);
      if ((await stat(file)).isFile()) return file;
    } catch {
      /* not here */
    }
  }
  return null;
}

/**
 * The environment a summarizer runs with: the app's own, minus what would make a CLI think it
 * runs inside another agent's session (a dev server started from Claude Code sets these).
 */
export function runnerEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env };
  // Only these two: other CLAUDE_CODE_* variables choose the person's login (e.g. Bedrock).
  delete out.CLAUDECODE;
  delete out.CLAUDE_CODE_ENTRYPOINT;
  return out;
}

/**
 * Runs summarizer CLIs: the prompt on stdin, output read up to a cap, killed after `timeoutMs`
 * and on `stopAll` (the app quitting or the beta turned off).
 */
export class BriefRunner {
  private live = new Set<ReturnType<Spawn>>();
  constructor(
    private spawn: Spawn = nodeSpawn as unknown as Spawn,
    private env: () => NodeJS.ProcessEnv = () => runnerEnv(),
  ) {}
  get running() {
    return this.live.size;
  }
  run(
    adapter: BriefEngineAdapter,
    binary: string,
    run: EngineRun,
    prompt: string,
    timeoutMs: number,
  ): Promise<RunOutcome> {
    return new Promise((resolve) => {
      let child: ReturnType<Spawn>;
      try {
        child = this.spawn(binary, adapter.argv(run), {
          cwd: run.runnerDir,
          env: this.env(),
          // A background run never opens a console window (packaged Windows app).
          windowsHide: true,
        });
      } catch (e) {
        resolve({
          ...adapter.parse(''),
          error: e instanceof Error ? e.message : 'spawn-failed',
          timedOut: false,
        });
        return;
      }
      this.live.add(child);
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let done = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGTERM');
        setTimeout(() => child.exitCode === null && child.kill('SIGKILL'), 3000).unref?.();
      }, timeoutMs);
      timer.unref?.();
      const finish = (code: number | null, failure?: string) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        this.live.delete(child);
        const parsed = adapter.parse(stdout);
        const error = timedOut
          ? 'timeout'
          : failure
            ? failure
            : parsed.error && code
              ? `${parsed.error}${stderr.trim() ? `: ${stderr.trim().split('\n').at(-1)!.slice(0, 200)}` : ''}`
              : parsed.error;
        // Only a run that ended well counts: a brief printed before a failure is not kept.
        const ok = !timedOut && !failure && code === 0;
        resolve({
          ...parsed,
          patch: ok ? parsed.patch : null,
          error: ok ? error : (error ?? (timedOut ? 'timeout' : `exit-${code ?? 'signal'}`)),
          timedOut,
        });
      };
      child.stdout?.setEncoding('utf8');
      child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', (d: string) => {
        if (stdout.length < OUTPUT_CAP) stdout += d;
      });
      child.stderr?.on('data', (d: string) => {
        if (stderr.length < 65536) stderr += d;
      });
      child.on('error', (e: Error) => finish(null, e.message));
      child.on('close', (code: number | null) => finish(code));
      child.stdin?.on('error', () => {});
      child.stdin?.end(prompt);
    });
  }
  /**
   * Stops every run in flight (quit, or the beta turned off): SIGTERM, then SIGKILL for one still
   * there after `graceMs`. Resolves once every one has exited (or the grace twice over).
   */
  stopAll(graceMs = 3000): Promise<void> {
    const children = [...this.live];
    if (!children.length) return Promise.resolve();
    const exited = children.map(
      (child) =>
        new Promise<void>((resolve) => {
          if (child.exitCode !== null) return resolve();
          child.on('close', () => resolve());
        }),
    );
    for (const child of children) child.kill('SIGTERM');
    const kill = setTimeout(() => {
      for (const child of children) if (child.exitCode === null) child.kill('SIGKILL');
    }, graceMs);
    kill.unref?.();
    return Promise.race([
      Promise.all(exited).then(() => undefined),
      new Promise<void>((resolve) => setTimeout(resolve, graceMs * 2).unref?.()),
    ]).finally(() => clearTimeout(kill));
  }
}
