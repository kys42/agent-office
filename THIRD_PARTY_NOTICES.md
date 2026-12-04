# Third-party notices

Agent Office itself is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE.md) — noncommercial use only. The third-party components below keep their own licenses, which this does not change. User-provided design assets are reused with the user's explicit instruction from kys42/claude-skills, commit 9a644d65.

## Pixel Agents

`src/lib/pathfinding.ts` adapts four-connected BFS from `webview-ui/src/office/layout/tileMap.ts` at pixel-agents-hq/pixel-agents commit 3537e14. Copyright (c) 2026 Pablo De Lucca. MIT License. The original source and complete license are in `vendor/pixel-agents/`. No Pixel Agents character/furniture artwork is incorporated.

## Packaged dependencies

React, React DOM, Lucide, Zod, MCP TypeScript SDK, xterm.js (`@xterm/xterm`, `@xterm/addon-fit`, and `@xterm/headless` with `@xterm/addon-serialize` in the terminal host daemon, MIT), node-pty (MIT, macOS desktop app only; its N-API prebuild is unpacked next to the asar), Pretendard (OFL-1.1, UI typeface), Galmuri (OFL-1.1, pixel lettering inside the office scene), and JetBrains Mono (OFL-1.1, numerals and code) are used under their package licenses. Copies are in `public/licenses/` and shipped to `dist/licenses/`. Electron includes its own LICENSE and Chromium notices in the application distribution. The package lock records exact resolved versions.

Research checkouts under `.research/` are not shipped or added to Git. Claude-Mem was inspected for architecture and format comparison; its implementation code was not copied. CASS and MCP Agent Mail include additional license riders and no implementation from those repositories is incorporated.

## Orca session ingestion

Copyright (c) 2026 Lovecast Inc. MIT License. From stablyai/orca commit ea6a6d60774ac2b74bb6692d1798e3ab13b99ae0: JSONL byte reader, record budget, Codex non-user-origin classifier, and value helpers. Source paths, SHA-256 checksums and limited modifications are in `vendor/orca/manifest.json`; original and runtime copies and complete license are preserved in `vendor/orca/`. `tests/orca-origin.test.ts` ports the original origin test suite; reader boundary cases also inform `tests/ingestion-conformance.test.ts`. The complete license ships in `public/licenses/orca-LICENSE.txt`.

## Terminal host

`desktop/term-host/` is an independent TypeScript implementation. Its socket publication follows the endpoint-ownership rules documented in Orca's `src/main/daemon/AGENTS.md` and `daemon-endpoint-ownership.ts`, and its restored input modes follow Orca's `terminal-mode-rehydrate-sequences.ts` (stablyai/orca, MIT, Copyright (c) 2026 Lovecast Inc.) and Superset's reattach fixes. No Orca or Superset source is copied. Details: `docs/development/TERM-HOST.md`.

## Agent Sessions parser policies

Copyright (c) 2026 Alexander Malakhov. MIT License. Claude nested subagent path/sidecar detection and title precedence are adapted from `AgentSessions/Services/ClaudeSessionParser.swift`, commit b7893c772b0014918211f1c45a5ab58add229703. The port is in `server/adapters/identity.ts`, `claude.ts`, and `normalize.ts`. Upstream copies and the full license are preserved in `vendor/agent-sessions/`; the license ships in `public/licenses/agent-sessions-LICENSE.txt`. Swift application code is not bundled.

## Antigravity formats

`server/adapters/antigravity.ts`, `desktop/composer/antigravity.ts` and `desktop/agy-terminal.ts` are independent TypeScript implementations. No upstream source is copied. The on-disk formats and the `agy` screen rules they follow are documented by stablyai/orca (commit ef7e03f, MIT, Copyright (c) 2026 Lovecast Inc.: `agent-state-rules/antigravity.json`, `antigravity-text-composer.ts`, its agy PTY captures, `tui-agent-config.ts`), jazzyalex/agent-sessions (MIT), farion1231/cc-switch (MIT), kenn-io/agentsview (MIT), Dicklesworthstone/franken_agent_detection (MIT), jhlee0409/omnilogue (MIT) and Draculabo/AntigravityManager (license not stated; only its documented column meanings are relied on). The test fixtures in `tests/fixtures/antigravity/` are synthetic.

## Acorn and usage-reference research

Acorn parses literal JavaScript call syntax without executing transcript content. MIT License, Copyright (C) 2012-2022 by various contributors. The complete license ships in `public/licenses/acorn-LICENSE.txt`; `package-lock.json` pins the version.

The quota service is an independent TypeScript implementation informed by Orca's `claude-oauth-usage-request.ts` / `codex-rpc-rate-limit-probe.ts` (same pinned commit above), and Agent Sessions' OAuth credential resolver / Codex CLI probe (same pinned commit above). No additional upstream runtime module is copied. Provenance and limits: `docs/development/USAGE-AND-WORKSPACE.md`.
