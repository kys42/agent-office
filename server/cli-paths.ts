import { accessSync, constants, readdirSync, statSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
/**
 * Native binaries first: the npm `codex` launcher is a node script, and an app opened from
 * Finder has no node on its PATH (the same list as desktop/terminals.ts).
 */
export const bundledCodex = ['ChatGPT', 'Codex'].flatMap((app) => [
  `/Applications/${app}.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex`,
  `/Applications/${app}.app/Contents/Resources/codex-cli/bin/codex`,
]);
const macNative = [
  ...bundledCodex,
  '/opt/homebrew/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex',
  '/usr/local/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex',
  '/usr/local/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-x64/vendor/x86_64-apple-darwin/bin/codex',
];
/** Where the engine's CLI is installed (never runs it to find out). */
export function cliPaths(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  home = os.homedir(),
  platform: NodeJS.Platform = process.platform,
  /** The usual install folders besides PATH (tests pass none, to stay off this machine's). */
  system: readonly string[] = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'],
  native: readonly string[] = platform === 'darwin' && name === 'codex' ? macNative : [],
  arch: string = process.arch,
  codexHome = env.CODEX_HOME || path.join(home, '.codex'),
): string[] {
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
  const managed: string[] = [];
  if (name === 'codex') {
    const releases = p.join(codexHome, 'packages', 'app-server-daemon', 'releases');
    try {
      for (const version of readdirSync(releases).sort((a, b) =>
        b.localeCompare(a, undefined, { numeric: true }),
      ))
        managed.push(
          p.join(releases, version, 'bin', platform === 'win32' ? 'codex.exe' : 'codex'),
        );
    } catch {
      /* optional managed installation */
    }
  }
  return [...new Set([...managed, ...native, ...candidates])];
}

export function executable(file: string) {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

type Command = 'exec' | 'queue' | 'app-server';
const needed: Record<Command, string[]> = {
  queue: ['--thread', '--message'],
  exec: ['--json', '--ephemeral', '--output-schema', '--ignore-user-config', '--ignore-rules'],
  'app-server': ['app-server'],
};
const run = promisify(execFile);
export async function compatibleCodex(command: Command, candidates: string[]) {
  for (const file of candidates.filter(executable)) {
    try {
      const { stdout } = await run(file, [command, '--help'], { timeout: 2000, windowsHide: true });
      if (needed[command].every((flag) => stdout.includes(flag))) return file;
    } catch {
      /* try the next installation */
    }
  }
  return null;
}
const recent = new Map<Command, { at: number; result: Promise<string | null> }>();
export function resolveCodex(command: Command) {
  const entry = recent.get(command);
  if (entry && Date.now() - entry.at < 30_000) return entry.result;
  const result = compatibleCodex(command, cliPaths('codex'));
  recent.set(command, { at: Date.now(), result });
  return result;
}
export async function findCli(...args: Parameters<typeof cliPaths>): Promise<string | null> {
  if (args.length === 1 && args[0] === 'codex') return resolveCodex('exec');
  return cliPaths(...args).find(executable) ?? null;
}
