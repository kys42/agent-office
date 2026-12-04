import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  BRIEF_PATCH_JSON_SCHEMA,
  normalizePatch,
  patchFromText,
  type BriefEngine,
  type BriefPatch,
  type BriefUsage,
} from '../../src/shared/brief.js';

/** What a finished run said: the patch (or why there is none) and what it used. */
export interface EngineResult {
  patch: BriefPatch | null;
  usage: BriefUsage;
  error: string | null;
}
export interface EngineRun {
  model: string;
  /** The dedicated working directory: the office never shows sessions started in it. */
  runnerDir: string;
  /** `BRIEF_PATCH_JSON_SCHEMA` written to a file, for engines that take a path. */
  schemaFile: string;
  /** The instructions, for engines that take them apart from the data. */
  system: string;
}
/**
 * One summarizer CLI. Every engine runs the same way — the prompt on stdin, no tools, no
 * permissions, no saved session, the user's existing login — and only its flags and output
 * differ. Call sites never branch on the engine; they go through this interface.
 */
export interface BriefEngineAdapter {
  id: BriefEngine;
  /** The executable's name (resolved to a path by `findCli`). */
  command: string;
  argv(run: EngineRun): string[];
  /** What goes on stdin: the data, and the instructions where argv cannot carry them. */
  stdin(system: string, data: string): string;
  parse(stdout: string): EngineResult;
  /**
   * Why this engine must not run here, or null. Checked before any conversation is sent (e.g. a
   * destination the brief's flags would change from the one the person's CLI normally uses).
   */
  preflight?(env: NodeJS.ProcessEnv, home: string): Promise<string | null>;
}
/**
 * Whether a Codex `config.toml` routes requests somewhere of its own (another model provider,
 * a custom base URL or a profile) or restricts which login may be used (a forced workspace or
 * login method). `--ignore-user-config` (which keeps the brief tool-free)
 * would drop that routing and send the conversation to the default provider instead.
 */
export function codexCustomRouting(toml: string): boolean {
  // Bare, quoted or dotted keys (`model_provider =`, `"openai_base_url" =`,
  // `model_providers.x.base_url =`) and table headers (`[model_providers.x]`, `[profiles.x]`).
  const key = String.raw`["']?(model_provider|openai_base_url|chatgpt_base_url|base_url|profile|model_providers|profiles|forced_chatgpt_workspace_id|forced_login_method)["']?`;
  return new RegExp(String.raw`^\s*(${key}\s*[=.]|\[\s*${key}\s*[.\]])`, 'm').test(toml);
}
const NO_USAGE: BriefUsage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: null };
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/**
 * Claude Code in print mode (`claude --help`, 2.1.x):
 * - `-p --output-format json`: one result object with `result`, `is_error`, `total_cost_usd`
 *   and `usage` (`input_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`,
 *   `output_tokens`); `--json-schema` adds the validated answer as `structured_output`.
 * - `--no-session-persistence`: no transcript is written (nothing for the office to find).
 * - `--safe-mode`: no CLAUDE.md, hooks, plugins, MCP servers or skills; login and models as usual.
 * - `--tools ""` (no tools), `--strict-mcp-config` (no MCP config), `--permission-prompts none`.
 * - `--system-prompt`: our short instructions replace Claude Code's own system prompt (measured:
 *   about 3.8k input tokens of overhead per run without it). `--effort low`: little thinking.
 */
export const claudeEngine: BriefEngineAdapter = {
  id: 'claude',
  command: 'claude',
  argv: ({ model, system }) => [
    '-p',
    '--output-format',
    'json',
    '--no-session-persistence',
    '--safe-mode',
    '--tools',
    '',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--permission-prompts',
    'none',
    '--max-budget-usd',
    '0.5',
    '--system-prompt',
    system,
    '--effort',
    'low',
    '--json-schema',
    JSON.stringify(BRIEF_PATCH_JSON_SCHEMA),
    ...(model ? ['--model', model] : []),
  ],
  stdin: (_system, data) => data,
  parse(stdout) {
    let out: Record<string, unknown>;
    try {
      // One JSON object (the whole output, else its last line that is one, in case anything was
      // printed before it).
      const whole = stdout.trim();
      try {
        out = record(JSON.parse(whole));
      } catch {
        const line = whole
          .split('\n')
          .reverse()
          .find((l) => l.trim().startsWith('{'));
        out = record(JSON.parse(line ?? whole));
      }
    } catch {
      return { patch: null, usage: NO_USAGE, error: 'unreadable-output' };
    }
    const u = record(out.usage);
    const usage: BriefUsage = {
      inputTokens:
        num(u.input_tokens) + num(u.cache_creation_input_tokens) + num(u.cache_read_input_tokens),
      cachedTokens: num(u.cache_read_input_tokens),
      outputTokens: num(u.output_tokens),
      costUsd: typeof out.total_cost_usd === 'number' ? num(out.total_cost_usd) : null,
    };
    if (out.is_error === true || (out.subtype && out.subtype !== 'success'))
      return {
        patch: null,
        usage,
        error: String(out.result || out.subtype || 'error').slice(0, 300),
      };
    const patch =
      normalizePatch(out.structured_output) ??
      (typeof out.result === 'string' ? patchFromText(out.result) : null);
    return { patch, usage, error: patch ? null : 'invalid-brief' };
  },
};

/**
 * Codex non-interactively (`codex exec --help`, 0.17x):
 * - `exec --json`: JSONL events. `item.completed` with an `agent_message` item carries the
 *   answer's `text`; `turn.completed` carries `usage` (`input_tokens`, `cached_input_tokens`,
 *   `output_tokens`); `turn.failed` / `error` say why it failed. No cost is reported.
 * - `--ephemeral`: no session files are written. `-C <dir>`: the working root.
 * - `--sandbox read-only`, `--ignore-user-config` (no MCP servers, hooks or profiles; the login
 *   in CODEX_HOME still applies), `--ignore-rules`, `--skip-git-repo-check`.
 * - `--output-schema <file>`: the answer must match the brief's JSON Schema.
 */
export const CODEX_TOOLS_OFF = [
  'shell_tool',
  'code_mode_host',
  'apps',
  'plugins',
  'browser_use',
  'computer_use',
  'in_app_browser',
  'image_generation',
  'skill_search',
  'multi_agent',
  'hooks',
  // Reads an image file from disk into the request: off too (image_generation is another tool).
  'view_image',
] as const;
export const codexEngine: BriefEngineAdapter = {
  id: 'codex',
  command: 'codex',
  argv: ({ model, runnerDir, schemaFile }) => [
    'exec',
    '--json',
    '--ephemeral',
    '--skip-git-repo-check',
    '--sandbox',
    'read-only',
    '--ignore-user-config',
    '--ignore-rules',
    '--color',
    'never',
    // No tools: `codex features list` (0.173) names these; read-only alone still lets a shell read.
    ...CODEX_TOOLS_OFF.flatMap((feature) => ['--disable', feature]),
    '-C',
    runnerDir,
    '--output-schema',
    schemaFile,
    ...(model ? ['--model', model] : []),
    // Low reasoning effort: a short patch needs little thought (`model_reasoning_effort`).
    '-c',
    'model_reasoning_effort="low"',
    // Provider-side web search is a separate tool: off as well.
    '-c',
    'web_search="disabled"',
    // No AGENTS.md (or fallback instruction files) from the runner folder or its repository.
    '-c',
    'project_doc_max_bytes=0',
    // The prompt comes on stdin.
    '-',
  ],
  // A config.toml that routes to another provider: refuse rather than send to the default one.
  async preflight(env, home) {
    const file = path.join(env.CODEX_HOME || path.join(home, '.codex'), 'config.toml');
    let toml: string;
    try {
      toml = await readFile(file, 'utf8');
    } catch (e) {
      // No config: the default provider is the person's own. Unreadable: not known, so not sent.
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      return 'codex-provider';
    }
    return codexCustomRouting(toml) ? 'codex-provider' : null;
  },
  // No separate system prompt in `codex exec`: the instructions lead the data.
  stdin: (system, data) => `${system}\n\n${data}`,
  parse(stdout) {
    let text: string | null = null;
    let usage: BriefUsage = NO_USAGE;
    let failed: string | null = null;
    let streamError: string | null = null;
    let completed = false;
    for (const line of stdout.split('\n')) {
      if (!line.trim().startsWith('{')) continue;
      let event: Record<string, unknown>;
      try {
        event = record(JSON.parse(line));
      } catch {
        continue;
      }
      const item = record(event.item);
      if (event.type === 'item.completed' && item.type === 'agent_message')
        text = typeof item.text === 'string' ? item.text : text;
      else if (event.type === 'turn.completed') {
        completed = true;
        const u = record(event.usage);
        usage = {
          inputTokens: num(u.input_tokens),
          cachedTokens: num(u.cached_input_tokens),
          outputTokens: num(u.output_tokens),
          costUsd: null,
        };
      } else if (event.type === 'turn.failed')
        failed = String(record(event.error).message || 'turn-failed').slice(0, 300);
      // A stream error can be recovered from (a reconnect): only the turn's end decides.
      else if (event.type === 'error') streamError = String(event.message || 'error').slice(0, 300);
    }
    // Only a completed turn counts: a failed one has no brief, whatever it printed before.
    const ok = completed && !failed;
    const error = failed ?? (ok ? null : (streamError ?? (completed ? null : 'incomplete')));
    const patch = text && ok ? patchFromText(text) : null;
    return {
      patch,
      usage,
      error: patch ? null : (error ?? (text ? 'invalid-brief' : 'no-answer')),
    };
  },
};

export const BRIEF_ENGINE_ADAPTERS: Record<BriefEngine, BriefEngineAdapter> = {
  claude: claudeEngine,
  codex: codexEngine,
};
