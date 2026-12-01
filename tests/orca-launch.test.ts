import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OrcaLaunch,
  orcaCreateArgs,
  orcaRefusal,
  localOrcaEnv,
  shellQuote,
  shellWord,
  type OrcaLaunchDeps,
} from '../desktop/orca-launch.js';

// The tests' own environment never decides the command: each test passes the one it means.
delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.CODEX_HOME;
const CL = "'/usr/bin/env' '-u' 'CLAUDE_CONFIG_DIR' ";
const CX = "'/usr/bin/env' '-u' 'CODEX_HOME' ";
const claude = {
  provider: 'claude' as const,
  nativeId: '4f1c2a3b-0000-4000-8000-000000000001',
  cwd: "/projects/a 'quoted' folder",
  title: '기능 담당',
  alias: '',
};
const codex = { ...claude, provider: 'codex' as const, nativeId: '01a15d10-2a38-75b3-af5d-e7e6b' };
const command = (args: string[]) => args.find((a) => a.startsWith('--command='))!.slice(10);

test('the Orca command resumes the conversation with single-quoted words', () => {
  const args = orcaCreateArgs(claude);
  assert.deepEqual(args, [
    'terminal',
    'create',
    "--worktree=path:/projects/a 'quoted' folder",
    '--title=기능 담당',
    `--command=${CL}'claude' '--resume' '${claude.nativeId}'`,
    '--focus',
    '--json',
  ]);
  assert.equal(command(orcaCreateArgs(codex)), `${CX}'codex' 'resume' '${codex.nativeId}'`);
});

test('the skip-permissions setting adds each agent’s own flag (same as tmux)', () => {
  assert.equal(
    command(orcaCreateArgs({ ...claude, skipPermissions: true })),
    `${CL}'claude' '--dangerously-skip-permissions' '--resume' '${claude.nativeId}'`,
  );
  assert.equal(
    command(orcaCreateArgs({ ...codex, skipPermissions: true })),
    `${CX}'codex' 'resume' '--dangerously-bypass-approvals-and-sandbox' '${codex.nativeId}'`,
  );
});

test('a folder inside a worktree: the tab opens at the worktree, the agent starts in the folder', () => {
  const root = "/Users/me/orca/workspaces/it's repo";
  const cwd = `${root}/ocr app`;
  const into = `'-C/Users/me/orca/workspaces/it'"'"'s repo/ocr app'`;
  const sid = '0b8e2f43-9c1d-4f6a-8b3e-2d7c5a1e9f00';
  const at = (s: object, env: NodeJS.ProcessEnv = {}, worktree = root) =>
    orcaCreateArgs({ ...claude, cwd, ...s }, 'darwin', env, worktree);
  // Resume: `env -u` pairs, then `-C<folder>`, then the agent; the tab at the worktree.
  assert.deepEqual(at({}), [
    'terminal',
    'create',
    `--worktree=path:${root}`,
    '--title=기능 담당',
    `--command=${CL}${into} 'claude' '--resume' '${claude.nativeId}'`,
    '--focus',
    '--json',
  ]);
  // A new Claude and a fork keep their words after it.
  assert.equal(
    command(at({ nativeId: 'new', fresh: true, sessionId: sid, initialMessage: "it's" })),
    `${CL}${into} 'claude' '--session-id' '${sid}' '--' 'it'"'"'s'`,
  );
  assert.equal(
    command(at({ fork: true, sessionId: sid, skipPermissions: true })),
    `${CL}${into} 'claude' '--dangerously-skip-permissions' '--session-id' '${sid}' '--fork-session' '--resume' '${claude.nativeId}'`,
  );
  // Codex resume, fork and new.
  assert.equal(command(at({ ...codex, cwd })), `${CX}${into} 'codex' 'resume' '${codex.nativeId}'`);
  assert.equal(
    command(at({ ...codex, cwd, fork: true })),
    `${CX}${into} 'codex' 'fork' '${codex.nativeId}'`,
  );
  assert.equal(
    command(at({ ...codex, cwd, nativeId: 'new', fresh: true })),
    `${CX}${into} 'codex'`,
  );
  // An agent home set: `-C` is an option of `env`, so before the `NAME=value`.
  assert.equal(
    command(at({ executable: '/opt/bin/claude' }, { CLAUDE_CONFIG_DIR: '/h/c' })),
    `'/usr/bin/env' ${into} 'CLAUDE_CONFIG_DIR=/h/c' '/opt/bin/claude' '--resume' '${claude.nativeId}'`,
  );
  // At the worktree's own folder nothing changes.
  assert.deepEqual(at({ cwd: root }), orcaCreateArgs({ ...claude, cwd: root }));
  assert.equal(command(at({ cwd: `${root}/` })).includes('-C'), false);
  // A worktree that does not hold the folder (or only starts with the same name) is refused.
  for (const other of ['/Users/me/orca/workspaces/it', `${cwd} 2`, `${root}/ocr`, 'relative'])
    assert.throws(() => at({}, {}, other), other);
  assert.throws(() => at({}, {}, `${root}\n`));
});

test('the tab title prefers the personal alias and drops control characters', () => {
  const title = (s: object) =>
    orcaCreateArgs({ ...claude, ...s })
      .find((a) => a.startsWith('--title='))!
      .slice(8);
  assert.equal(title({ alias: '내 동료' }), '내 동료');
  assert.equal(title({ title: 'a\nb\u001b[31m' }), 'a b [31m');
  assert.equal(title({ title: '' }), 'claude 4f1c2a3b');
  assert.equal(title({ title: 'x'.repeat(200) }).length, 60);
});

test('anything that could change the shell command is refused, not escaped', () => {
  for (const word of ["it's", 'a b', '$(id)', '`id`', 'a;b', 'a|b', '', 'x\ny', '~', '*'])
    assert.throws(() => shellWord(word), word);
  assert.equal(shellWord('--resume'), "'--resume'");
  for (const nativeId of ["x'; rm -rf ~; '", '$(id)', '-rf', 'a b', 'a\nb', ''])
    assert.throws(() => orcaCreateArgs({ ...claude, nativeId }), nativeId);
  assert.throws(() => orcaCreateArgs({ ...claude, cwd: 'relative/path' }));
  assert.throws(() => orcaCreateArgs({ ...claude, cwd: '/a\nb' }));
  assert.throws(() => orcaCreateArgs({ ...claude, cwd: null }));
  assert.throws(() => orcaCreateArgs({ ...claude, provider: 'openclaw' }));
  assert.throws(() => orcaCreateArgs({ ...claude, remote: { label: 'x' } as never }));
  assert.throws(() => orcaCreateArgs(claude, 'linux'));
});

/** A registered local workspace for the session's folder, as `orca worktree show` answers. */
const workspaceOf = (cwd: string) =>
  JSON.stringify({ ok: true, result: { worktree: { path: cwd, hostId: 'local' } } });

function fixture(
  options: {
    status?: unknown;
    create?: () => string;
    dir?: boolean;
    /** `terminal list` answers, one per call (the last one repeats). */
    lists?: unknown[];
    binary?: (name: string) => Promise<string>;
  } = {},
) {
  const calls: { file: string; args: string[]; timeout?: number }[] = [];
  const lists = [...(options.lists ?? [{ ok: true, result: { terminals: [] } }])];
  const deps: OrcaLaunchDeps = {
    platform: 'darwin',
    orca: () => '/bin/orca',
    directory: async () => options.dir ?? true,
    binary: options.binary,
    wait: async () => {},
    run: async (file, args, runOptions) => {
      calls.push({ file, args, timeout: runOptions?.timeout });
      if (file === '/usr/bin/open') return '';
      if (args[0] === 'status')
        return JSON.stringify(
          options.status ?? { ok: true, result: { runtime: { reachable: true } } },
        );
      if (args[0] === 'worktree' && args[1] === 'show')
        return workspaceOf(args[2].slice('--worktree=path:'.length));
      if (args[1] === 'list') return JSON.stringify(lists.length > 1 ? lists.shift() : lists[0]);
      if (args[1] === 'switch') return JSON.stringify({ ok: true });
      if (args[1] === 'create')
        return options.create?.() ?? JSON.stringify({ ok: true, result: {} });
      throw new Error('unexpected');
    },
  };
  return { calls, launcher: new OrcaLaunch(deps) };
}

test('offered only when Orca answers and the folder exists; status never creates', async () => {
  const f = fixture();
  assert.deepEqual(await f.launcher.status(claude), {
    available: true,
    command: `${CL}'claude' '--resume' '${claude.nativeId}'`,
  });
  assert.equal(
    f.calls.some((c) => c.args.includes('create')),
    false,
  );
  assert.equal(
    (
      await fixture({
        status: { ok: true, result: { runtime: { reachable: false } } },
      }).launcher.status(claude)
    ).available,
    false,
  );
  assert.equal((await fixture({ dir: false }).launcher.status(claude)).available, false);
  assert.equal(
    (await fixture().launcher.status({ ...claude, provider: 'openclaw' })).available,
    false,
  );
  const missing = new OrcaLaunch({ ...fixtureDeps(), orca: () => 'orca' });
  assert.equal((await missing.status(claude)).available, false);
});
const fixtureDeps = (): OrcaLaunchDeps => ({
  platform: 'darwin',
  orca: () => '/bin/orca',
  directory: async () => true,
  run: async () => {
    throw new Error('should not run');
  },
});

test('cancelling the confirmation creates nothing; confirming creates one tab', async () => {
  const f = fixture();
  const cancelled = await f.launcher.start(claude, async () => false);
  assert.equal(cancelled.launched, false);
  assert.equal(
    f.calls.some((c) => c.args.includes('create')),
    false,
  );
  let asked: unknown;
  const done = await f.launcher.start(claude, async (info) => {
    asked = info;
    return true;
  });
  assert.equal(done.launched, true);
  assert.deepEqual(asked, {
    cwd: claude.cwd,
    // Its own worktree: the tab opens in the conversation's folder itself.
    root: claude.cwd,
    command: `${CL}'claude' '--resume' '${claude.nativeId}'`,
    name: '기능 담당',
  });
  const creates = f.calls.filter((c) => c.args.includes('create'));
  assert.equal(creates.length, 1);
  assert.equal(creates[0].file, '/bin/orca');
});

test('an Orca refusal shows its reason and suggests tmux', async () => {
  const refusal = JSON.stringify({
    ok: false,
    error: {
      code: 'selector_not_found',
      message: 'selector_not_found',
      data: { nextSteps: ['No Orca workspace matched the worktree selector.'] },
    },
  });
  assert.equal(orcaRefusal(refusal), 'No Orca workspace matched the worktree selector.');
  assert.equal(orcaRefusal('not json'), '');
  const f = fixture({
    create: () => {
      throw Object.assign(new Error('exit 1'), { stdout: refusal });
    },
  });
  await assert.rejects(
    f.launcher.start(claude, async () => true),
    (e: Error) => e.message.includes('No Orca workspace matched') && e.message.includes('tmux'),
  );
  const g = fixture({ create: () => refusal });
  await assert.rejects(
    g.launcher.start(claude, async () => true),
    /tmux/,
  );
});

test('Orca not reachable at start: refused before asking', async () => {
  const f = fixture({ status: { ok: false } });
  let asked = false;
  await assert.rejects(
    f.launcher.start(claude, async () => (asked = true)),
    /Orca/,
  );
  assert.equal(asked, false);
});

test('Agent Branch Office’s agent home goes with the command, quoted; without one it is unset', () => {
  const home = "/Users/me/agent homes/it's claude";
  assert.equal(
    command(orcaCreateArgs(claude, 'darwin', { CLAUDE_CONFIG_DIR: home, CODEX_HOME: '/x' })),
    `'/usr/bin/env' 'CLAUDE_CONFIG_DIR=/Users/me/agent homes/it'"'"'s claude' 'claude' '--resume' '${claude.nativeId}'`,
  );
  assert.equal(
    command(orcaCreateArgs(codex, 'darwin', { CODEX_HOME: '/opt/codex' })),
    `'/usr/bin/env' 'CODEX_HOME=/opt/codex' 'codex' 'resume' '${codex.nativeId}'`,
  );
  // Each agent's own home only; the other one's variable is left alone.
  assert.equal(
    command(orcaCreateArgs(claude, 'darwin', { CODEX_HOME: '/opt/codex' })).startsWith(CL),
    true,
  );
  assert.throws(() => orcaCreateArgs(claude, 'darwin', { CLAUDE_CONFIG_DIR: 'relative' }));
  assert.throws(() => orcaCreateArgs(claude, 'darwin', { CLAUDE_CONFIG_DIR: '/a\nb' }));
  assert.equal(shellQuote("a'b"), `'a'"'"'b'`);
  assert.throws(() => shellQuote(''));
});

test('the launcher uses its own environment for the agent home', async () => {
  let created: string[] = [];
  const launcher = new OrcaLaunch({
    platform: 'darwin',
    orca: () => '/bin/orca',
    directory: async () => true,
    env: { CLAUDE_CONFIG_DIR: '/home/claude' },
    run: async (_file, args) => {
      if (args[0] === 'status')
        return JSON.stringify({ ok: true, result: { runtime: { reachable: true } } });
      if (args[0] === 'worktree') return workspaceOf(claude.cwd);
      if (args[1] === 'list') return JSON.stringify({ ok: true, result: { terminals: [] } });
      created = args;
      return JSON.stringify({ ok: true, result: {} });
    },
  });
  const info = await launcher.status(claude);
  assert.ok(info.command?.startsWith("'/usr/bin/env' 'CLAUDE_CONFIG_DIR=/home/claude' "));
  await launcher.start(claude, async () => true);
  assert.equal(command(created), info.command);
});
test('Orca calls stay on this computer even when a remote Orca runtime is selected', async () => {
  const seen: (NodeJS.ProcessEnv | undefined)[] = [];
  const launcher = new OrcaLaunch({
    platform: 'darwin',
    orca: () => '/bin/orca',
    directory: async () => true,
    env: { PATH: '/usr/bin', ORCA_ENVIRONMENT: 'remote-box', ORCA_PAIRING_CODE: 'secret' },
    run: async (_file, args, options) => {
      seen.push(options?.env);
      if (args[0] === 'worktree') return workspaceOf(claude.cwd);
      return args[0] === 'status'
        ? JSON.stringify({ ok: true, result: { runtime: { reachable: true } } })
        : JSON.stringify({ ok: true, result: {} });
    },
  });
  assert.equal((await launcher.start(claude, async () => true)).launched, true);
  assert.ok(seen.length >= 2);
  for (const env of seen) {
    assert.equal(env?.ORCA_ENVIRONMENT, undefined);
    assert.equal(env?.ORCA_PAIRING_CODE, undefined);
    assert.equal(env?.PATH, '/usr/bin');
  }
});

test('the older pairing variable never routes Orca elsewhere either', () => {
  const env = localOrcaEnv({ PATH: '/bin', ORCA_REMOTE_PAIRING: 'x', ORCA_ENVIRONMENT: 'y' });
  assert.deepEqual(env, { PATH: '/bin' });
});

test('fresh remote Orca uses a background tab and preserves a literal multiline prompt', async () => {
  const { execFileSync } = await import('node:child_process');
  const prompt = "hello 'quoted' $(printf injected);\nsecond `echo nope` ;";
  const args = orcaCreateArgs({
    ...claude,
    nativeId: 'new',
    fresh: true,
    background: true,
    initialMessage: prompt,
  });
  assert.ok(!args.includes('--focus'));
  const cmd = command(args);
  assert.ok(!cmd.includes('--resume'));
  // Replace only the trusted executable token with an argv printer, then let a real shell parse
  // its argv. Node, not printf: some printf builds (uutils on newer Ubuntu) swallow a `--` operand.
  const printArgs = `'${process.execPath}' '-e' 'process.stdout.write(process.argv.slice(2).map((a) => a + "\\0").join(""))' 'argv'`;
  const output = execFileSync('/bin/sh', ['-c', cmd.replace("'claude'", printArgs)]);
  assert.deepEqual(output.toString().split('\0'), ['--', prompt, '']);
});

test('fresh Orca refuses missing, mismatched and remote workspaces before creating', async () => {
  const s = { ...claude, nativeId: 'new', fresh: true, background: true };
  let worktree: unknown = { path: claude.cwd, hostId: 'local' };
  let creates = 0;
  const launcher = new OrcaLaunch({
    ...fixtureDeps(),
    run: async (_file, args) => {
      if (args[0] === 'status')
        return JSON.stringify({ ok: true, result: { runtime: { reachable: true } } });
      if (args[0] === 'worktree' && args[1] === 'show')
        return JSON.stringify({ ok: true, result: { worktree } });
      if (args[0] === 'worktree') return JSON.stringify({ ok: true, result: { worktrees: [] } });
      if (args[1] === 'list') return JSON.stringify({ ok: true, result: { terminals: [] } });
      creates++;
      return JSON.stringify({ ok: true });
    },
  });
  assert.equal((await launcher.status(s)).available, true);
  for (worktree of [
    undefined,
    { path: '/wrong', hostId: 'local' },
    { path: claude.cwd, hostId: 'remote' },
    { path: claude.cwd, hostId: 'local', identity: { executionHostId: 'remote' } },
  ]) {
    assert.equal((await launcher.status(s)).available, false);
    await assert.rejects(launcher.start(s, async () => true));
  }
  worktree = { path: claude.cwd, hostId: 'local' };
  await assert.rejects(
    launcher.start(s, async () => {
      worktree = undefined;
      return true;
    }),
  );
  assert.equal(creates, 0);
  worktree = { path: claude.cwd, hostId: 'local' };
  assert.equal((await launcher.start(s, async () => true)).launched, true);
  assert.equal(creates, 1);
});

/**
 * "Go to Orca" for a conversation whose tab sleeps in an Orca workspace (#380). Every Orca
 * answer here is synthetic: nothing runs Orca or reaches a terminal.
 */
const WS = '/Users/me/orca/workspaces/app';
const terminal = (handle: string, tabId: string, leafId: string, over: object = {}) => ({
  handle,
  tabId,
  leafId,
  title: 'claude',
  worktreePath: WS,
  connected: true,
  ...over,
});
const listed = (...terminals: unknown[]) => ({ ok: true, result: { terminals } });

function waking(
  options: {
    platform?: string;
    orca?: string;
    /** The `terminal create` answer, or a failure. */
    create?: () => string;
    /** `terminal list` answers, one per call (the last one repeats). */
    lists?: unknown[];
    close?: () => string;
    switched?: () => string;
  } = {},
) {
  const calls: { file: string; args: string[]; env?: NodeJS.ProcessEnv; timeout?: number }[] = [];
  const waits: number[] = [];
  const lists = [...(options.lists ?? [listed()])];
  const launcher = new OrcaLaunch({
    platform: options.platform ?? 'darwin',
    orca: () => options.orca ?? '/bin/orca',
    directory: async () => true,
    env: { PATH: '/usr/bin', ORCA_ENVIRONMENT: 'remote-box' },
    wait: async (ms) => {
      waits.push(ms);
    },
    run: async (file, args, runOptions) => {
      calls.push({ file, args, env: runOptions?.env, timeout: runOptions?.timeout });
      if (file === '/usr/bin/open') return '';
      if (args[1] === 'create')
        return (
          options.create?.() ??
          JSON.stringify({ ok: true, result: { terminal: { handle: 'term-wake' } } })
        );
      if (args[1] === 'close') return options.close?.() ?? JSON.stringify({ ok: true });
      if (args[1] === 'list') return JSON.stringify(lists.length > 1 ? lists.shift() : lists[0]);
      if (args[1] === 'switch')
        return (
          options.switched?.() ??
          JSON.stringify({ ok: true, result: { focus: { navigated: true } } })
        );
      throw new Error('unexpected');
    },
  });
  const steps = () => calls.map((c) => (c.file === '/usr/bin/open' ? 'open' : c.args[1]));
  return { calls, waits, launcher, steps };
}

test('waking a sleeping workspace: a plain tab made and closed by its handle, then its tab', async () => {
  const f = waking({
    lists: [
      // Not back yet, then back next to another tab of the workspace.
      listed(),
      listed(terminal('term-other', 'tab-9', 'leaf-1'), terminal('term-it', 'tab-1', 'leaf-1')),
    ],
  });
  assert.equal(await f.launcher.reveal({ path: WS, paneKey: 'tab-1:leaf-1' }), 'tab');
  // Orca in front first, so it mounts the new tab at once and answers with its handle.
  assert.deepEqual(f.steps(), ['open', 'create', 'close', 'list', 'list', 'switch']);
  assert.deepEqual(f.calls[0], {
    file: '/usr/bin/open',
    args: ['-a', 'Orca'],
    env: undefined,
    timeout: 5000,
  });
  // A plain tab with a fixed title: never a command typed into it.
  assert.deepEqual(f.calls[1].args, [
    'terminal',
    'create',
    `--worktree=path:${WS}`,
    '--title=Agent Branch Office',
    '--focus',
    '--json',
  ]);
  assert.ok(f.calls.every((c) => !c.args.some((a) => a.startsWith('--command'))));
  // Exactly the tab Orca just made, by its handle.
  assert.deepEqual(f.calls[2].args, [
    'terminal',
    'close',
    '--terminal=term-wake',
    '--tab',
    '--json',
  ]);
  assert.deepEqual(f.calls[3].args.slice(0, 3), ['terminal', 'list', `--worktree=path:${WS}`]);
  // The tab whose `<tabId>:<leafId>` is the matched paneKey, not another one.
  assert.deepEqual(f.calls[5].args, ['terminal', 'switch', '--terminal=term-it', '--json']);
  assert.deepEqual(f.waits, [600, 600]);
  // Orca calls stay on this computer.
  for (const c of f.calls.filter((c) => c.file === '/bin/orca')) {
    assert.equal(c.env?.ORCA_ENVIRONMENT, undefined);
    assert.equal(c.env?.PATH, '/usr/bin');
  }
});

test('waking that fails before the workspace shows leaves only Orca in front', async () => {
  const refusals = [
    () => {
      throw Object.assign(new Error('exit 1'), { stdout: '{"ok":false}' });
    },
    () => JSON.stringify({ ok: false, error: { code: 'worktree_not_found' } }),
    () => 'not json',
  ];
  for (const create of refusals) {
    const f = waking({ create });
    assert.equal(await f.launcher.reveal({ path: WS, paneKey: 'tab-1:leaf-1' }), 'front');
    assert.deepEqual(f.steps(), ['open', 'create']);
  }
  // No Orca CLI, or a folder that is not one: nothing but Orca in front.
  const missing = waking({ orca: 'orca' });
  assert.equal(await missing.launcher.reveal({ path: WS }), 'front');
  assert.deepEqual(missing.steps(), ['open']);
  for (const folder of ['relative/app', `${WS}\nx`]) {
    const f = waking();
    assert.equal(await f.launcher.reveal({ path: folder }), 'front');
    assert.deepEqual(f.steps(), ['open']);
  }
});

test('no handle in the answer: nothing is closed; the workspace still shows', async () => {
  const f = waking({ create: () => JSON.stringify({ ok: true, result: {} }) });
  assert.equal(await f.launcher.reveal({ path: WS }), 'workspace');
  assert.deepEqual(f.steps(), ['open', 'create']);
  // A failed close leaves that tab to the person; its own tab is still looked for.
  const g = waking({
    close: () => {
      throw new Error('gone');
    },
    lists: [listed(terminal('term-it', 'tab-1', 'leaf-1'))],
  });
  assert.equal(await g.launcher.reveal({ path: WS, paneKey: 'tab-1:leaf-1' }), 'tab');
  assert.deepEqual(g.steps(), ['open', 'create', 'close', 'list', 'switch']);
});

test('its tab never coming back, or only elsewhere: the workspace shows, nothing switched', async () => {
  const f = waking({
    lists: [
      listed(
        // The same tab and pane ids in another workspace, and a near miss here.
        terminal('term-elsewhere', 'tab-1', 'leaf-1', { worktreePath: '/Users/me/other' }),
        terminal('term-near', 'tab-1', 'leaf-2'),
      ),
    ],
  });
  assert.equal(await f.launcher.reveal({ path: WS, paneKey: 'tab-1:leaf-1' }), 'workspace');
  assert.deepEqual(f.steps(), ['open', 'create', 'close', 'list', 'list', 'list', 'list', 'list']);
  assert.deepEqual(f.waits, [600, 600, 600, 600, 600]);
  // Not matched to one tab (`unknown`): the workspace only, no tab looked for.
  const g = waking();
  assert.equal(await g.launcher.reveal({ path: WS }), 'workspace');
  assert.deepEqual(g.steps(), ['open', 'create', 'close']);
  // Orca refusing the switch, or not navigating: still only the workspace.
  for (const switched of [
    () => JSON.stringify({ ok: true, result: { focus: { navigated: false } } }),
    () => {
      throw new Error('exit 1');
    },
  ]) {
    const h = waking({ switched, lists: [listed(terminal('term-it', 'tab-1', 'leaf-1'))] });
    assert.equal(await h.launcher.reveal({ path: WS, paneKey: 'tab-1:leaf-1' }), 'workspace');
  }
});

test('without a target, or off macOS, "Go to Orca" is what it was', async () => {
  const f = waking();
  assert.equal(await f.launcher.reveal(), 'front');
  assert.deepEqual(f.steps(), ['open']);
  const linux = waking({ platform: 'linux' });
  assert.equal(await linux.launcher.reveal({ path: WS, paneKey: 'tab-1:leaf-1' }), 'front');
  assert.equal(await linux.launcher.reveal(), 'front');
  assert.deepEqual(linux.calls, []);
});
