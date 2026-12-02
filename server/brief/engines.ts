import {
  BRIEF_JSON_SCHEMA,
  briefFromText,
  normalizeBrief,
  type BriefContent,
  type BriefEngine,
  type BriefUsage,
} from '../../src/shared/brief.js';

/** What a finished run said: the brief (or why there is none) and what it used. */
export interface EngineResult {
  brief: BriefContent | null;
  usage: BriefUsage;
  error: string | null;
}
export interface EngineRun {
  model: string;
  /** The dedicated working directory: the office never shows sessions started in it. */
  runnerDir: string;
  /** `BRIEF_JSON_SCHEMA` written to a file, for engines that take a path. */
  schemaFile: string;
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
  parse(stdout: string): EngineResult;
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
 */
export const claudeEngine: BriefEngineAdapter = {
  id: 'claude',
  command: 'claude',
  argv: ({ model }) => [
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
    '--json-schema',
    JSON.stringify(BRIEF_JSON_SCHEMA),
    ...(model ? ['--model', model] : []),
  ],
  parse(stdout) {
    let out: Record<string, unknown>;
    try {
      // One JSON object; take the last line that is one in case anything was printed before it.
      const line = stdout
        .trim()
        .split('\n')
        .reverse()
        .find((l) => l.trim().startsWith('{'));
      out = record(JSON.parse(line ?? stdout));
    } catch {
      return { brief: null, usage: NO_USAGE, error: 'unreadable-output' };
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
        brief: null,
        usage,
        error: String(out.result || out.subtype || 'error').slice(0, 300),
      };
    const brief =
      normalizeBrief(out.structured_output) ??
      (typeof out.result === 'string' ? briefFromText(out.result) : null);
    return { brief, usage, error: brief ? null : 'invalid-brief' };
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
    // The prompt comes on stdin.
    '-',
  ],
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
    const brief = text && ok ? briefFromText(text) : null;
    return {
      brief,
      usage,
      error: brief ? null : (error ?? (text ? 'invalid-brief' : 'no-answer')),
    };
  },
};

export const BRIEF_ENGINE_ADAPTERS: Record<BriefEngine, BriefEngineAdapter> = {
  claude: claudeEngine,
  codex: codexEngine,
};
