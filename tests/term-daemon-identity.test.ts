// The real daemon (#458), isolated in a throwaway data dir: it reports who it is (binary, script
// hash, app version) in hello and list, a session that ends at once keeps its last screen for
// the failure card, and stopping it lets the next launch start a new one. Never runs an agent,
// never touches the app's data dir or a daemon of the person's. Skipped where node-pty cannot
// load (it is an optional native dependency).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import {
  TermHostClient,
  defaultConnectDeps,
  type DaemonCommand,
} from '../desktop/term-host/client';
import { termHostPaths } from '../desktop/term-host/endpoint';
import { realPath } from '../desktop/term-host/identity';
import { TermBuiltin } from '../desktop/term-builtin';
import { daemonPids } from '../desktop/term-daemon-control';
import { classifyLaunchFailure, quickExit } from '../src/shared/term-failure';

function nodePtyMissing() {
  if (process.platform === 'win32') return 'needs /bin/sh';
  try {
    createRequire(import.meta.url)(['node', 'pty'].join('-'));
    return false;
  } catch (error) {
    return `node-pty unavailable: ${(error as Error).message.split('\n')[0]}`;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test(
  'the daemon tells who it is, keeps a quick exit’s screen, and stops for a new one',
  { skip: nodePtyMissing(), timeout: 60_000 },
  async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'th-identity-'));
    const script = path.resolve('desktop/term-host/daemon.ts');
    const command = (version: string): DaemonCommand => ({
      execPath: process.execPath,
      args: ['--import', import.meta.resolve('tsx'), script, '--app-version', version],
      script,
    });
    const pids: number[] = [];
    try {
      // An app of version 1 starts the daemon.
      const v1 = new TermBuiltin({
        dataDir,
        daemon: command('1.0.0'),
        version: '1.0.0',
        requestMs: 5_000,
      });
      const env = { PATH: process.env.PATH ?? '/usr/bin:/bin', TERM: 'xterm-256color', LANG: 'C' };
      await v1.create({
        id: 'keep',
        argv: ['/bin/sh', '-c', 'exec cat'],
        cwd: dataDir,
        env,
        cols: 80,
        rows: 24,
      });
      // What `hello` answers, on a connection of its own.
      const paths = termHostPaths(dataDir);
      const raw = new TermHostClient(await defaultConnectDeps.connect(paths.socket));
      const told = await raw.hello(readFileSync(paths.token, 'utf8').trim(), 'identity-test');
      raw.close();
      assert.equal(told.protocol, 2);
      assert.equal(realPath(told.execPath!), realPath(process.execPath));
      assert.equal(told.version, '1.0.0');
      assert.equal(told.guardedShutdown, true);
      assert.match(told.build ?? '', /^[0-9a-f]{16}$/);
      assert.ok(told.exec && told.exec.ino > 0 && told.exec.size > 0);
      const list = (await v1.listing(true))!;
      pids.push(list.daemon.pid);
      // Its process title keeps its socket: found by its endpoint even without the pid it told.
      const table = execFileSync('/bin/ps', ['-axo', 'pid=,command='], { encoding: 'utf8' });
      assert.deepEqual(daemonPids(table, paths.socket), [list.daemon.pid]);
      assert.equal(list.daemon.version, '1.0.0');
      assert.equal(list.daemon.build, told.build);
      // Its own app finds it current; an app of version 2 finds it of an earlier install.
      assert.deepEqual(v1.staleness(list.daemon), []);
      const v2 = new TermBuiltin({
        dataDir,
        daemon: command('2.0.0'),
        version: '2.0.0',
        requestMs: 5_000,
      });
      assert.deepEqual(v2.staleness(list.daemon), ['version']);

      // A program that cannot read its folder ends at once: its last screen is kept.
      await v1.create({
        id: 'fails',
        argv: [
          '/bin/sh',
          '-c',
          'printf "Can\'t read the current directory (EINTR). Start Claude Code from a different directory.\\n"; exit 1',
        ],
        cwd: dataDir,
        env,
        cols: 80,
        rows: 24,
      });
      let last: Awaited<ReturnType<TermBuiltin['lastScreen']>> = null;
      for (let i = 0; i < 100 && !last; i++) {
        last = await v1.lastScreen('fails');
        if (!last) await sleep(50);
      }
      assert.ok(last, 'the ended session’s screen is kept');
      assert.equal(last.stats.exit?.code, 1);
      assert.ok(quickExit({ startedAt: last.stats.createdAt, exit: last.stats.exit! }));
      assert.ok(last.lines.some((l) => l.includes("Can't read the current directory (EINTR)")));
      const failure = classifyLaunchFailure({
        session: 'fails',
        lines: last.lines,
        code: 1,
        signal: null,
        seconds: 0.1,
        cwd: path.join(os.homedir(), 'Documents', 'x'),
        program: 'sh',
        home: os.homedir(),
        daemonOutdated: true,
        mac: true,
      });
      assert.equal(failure.kind, 'folder-access');
      assert.deepEqual(failure.actions, ['daemon-update']);
      // A live session has no last screen to read (and is not attached by asking).
      assert.equal(await v1.lastScreen('keep'), null);

      // Version 2 stops it (its sessions end) and its next launch starts its own daemon.
      assert.equal(await v2.shutdown(), true);
      assert.equal(await v2.listing(true), null);
      await sleep(200);
      assert.equal(alive(pids[0]), false, 'the old daemon is gone');
      await v2.create({
        id: 'again',
        argv: ['/bin/sh', '-c', 'exec cat'],
        cwd: dataDir,
        env,
        cols: 80,
        rows: 24,
      });
      const next = (await v2.listing(true))!;
      pids.push(next.daemon.pid);
      assert.notEqual(next.daemon.pid, pids[0]);
      assert.equal(next.daemon.version, '2.0.0');
      assert.deepEqual(v2.staleness(next.daemon), []);
      assert.deepEqual(
        next.sessions.map((s) => s.id),
        ['again'],
      );
      assert.equal(await v2.shutdown(), true);
      v1.close();
      v2.close();
    } finally {
      for (const pid of pids) if (alive(pid)) process.kill(pid, 'SIGKILL');
      await rm(dataDir, { recursive: true, force: true });
    }
  },
);

/** The app's Electron run as Node, and the bundled daemon, when both are here (macOS). */
function electronDaemon() {
  if (process.platform !== 'darwin') return 'macOS only';
  if (nodePtyMissing()) return 'node-pty unavailable';
  try {
    const electron = createRequire(import.meta.url)('electron') as unknown as string;
    const entry = path.resolve('dist-desktop/term-host.cjs');
    if (!existsSync(electron) || !existsSync(entry)) return 'needs Electron and a build';
    return false;
  } catch {
    return 'needs Electron';
  }
}

test(
  'run as Node by Electron (as the app runs it), the daemon’s title keeps its socket in ps',
  { skip: electronDaemon(), timeout: 60_000 },
  async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'th-electron-'));
    const electron = createRequire(import.meta.url)('electron') as unknown as string;
    const entry = path.resolve('dist-desktop/term-host.cjs');
    let pid = 0;
    try {
      const builtin = new TermBuiltin({
        dataDir,
        daemon: {
          execPath: electron,
          args: ['--max-semi-space-size=4', '--expose-gc', entry, '--app-version', '1.0.0'],
          script: entry,
        },
        version: '1.0.0',
        requestMs: 5_000,
      });
      await builtin.create({
        id: 'keep',
        argv: ['/bin/sh', '-c', 'exec cat'],
        cwd: dataDir,
        env: { PATH: '/usr/bin:/bin' },
        cols: 80,
        rows: 24,
      });
      const list = (await builtin.listing(true))!;
      pid = list.daemon.pid;
      assert.equal(realPath(list.daemon.execPath!), realPath(electron));
      assert.deepEqual(builtin.staleness(list.daemon), []);
      const table = execFileSync('/bin/ps', ['-axo', 'pid=,command='], { encoding: 'utf8' });
      const socket = termHostPaths(dataDir).socket;
      // By its title alone (no pid told), and by the pid it told.
      assert.deepEqual(daemonPids(table, socket), [pid]);
      assert.deepEqual(daemonPids(table, socket, pid), [pid]);
      assert.equal(await builtin.shutdown(), true);
      builtin.close();
    } finally {
      if (pid && alive(pid)) process.kill(pid, 'SIGKILL');
      await rm(dataDir, { recursive: true, force: true });
    }
  },
);
