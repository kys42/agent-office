# Agent Branch Office

[한국어](README.ko.md) · [Homepage](https://kys42.github.io/agent-branch-office/) · [Try the sample office](https://kys42.github.io/agent-branch-office/demo/?demo&lang=en)

[![App screenshot showing sample coding sessions grouped by project](website/assets/office-en.webp)](https://kys42.github.io/agent-branch-office/)

**Your coding agents have a branch office. It’s on your desktop.** Claude Code, Codex, OpenClaw and Antigravity sessions share desks by project and Git branch. Keep browsing while they work. Click a coworker to read a question, send a reply or open its terminal.

## Get the desktop preview

The current preview installer uses the original **Agent Office** name.

| Computer | Download | Install |
| --- | --- | --- |
| macOS · Apple Silicon | [Signed and notarized DMG](https://github.com/kys42/agent-branch-office/releases/download/v0.1.0-preview.1/Agent-Office-0.1.0-macOS-arm64-a32ca77.dmg) | Drag Agent Office to Applications. |
| Windows · x64 | [Portable ZIP · unsigned](https://github.com/kys42/agent-branch-office/releases/download/v0.1.0-preview.1/Agent-Office-0.1.0-Windows-x64-a32ca77.zip) | Extract the whole folder, then open `Agent Office.exe`. |

[Release notes & SHA-256 checksums](https://github.com/kys42/agent-branch-office/releases/tag/v0.1.0-preview.1) · [Windows feature support](docs/development/WINDOWS.md) · [Watch the 28-second desktop highlights](https://kys42.github.io/agent-branch-office/assets/showcase/desktop-highlights-en.mp4)

## A desktop you can play with

[![A working desktop with release notes, tiny teammates and Coco’s open conversation.](website/assets/showcase/features-en.webp)](https://kys42.github.io/agent-branch-office/#desk-2)

**Four desktop modes** · Drag a project flag to move the whole team. Line desks along your editor, shrink them to miniature desks with status dots, or keep a single pet in the corner. Write a release note, open Coco’s update and reply without losing the note or checklist. “Try this mode” opens the app’s actual dock renderer. [Explore](https://kys42.github.io/agent-branch-office/#desk-modes)

**Popup chat** · Click a teammate to read your request, progress and the final reply. Pin the conversation, open its files and send a follow-up to a connected terminal. Each teammate keeps its own unfinished draft. [Explore](https://kys42.github.io/agent-branch-office/#popup-chat)

**Built-in terminal** · Launch Claude Code or Codex in the experimental terminal on macOS or Linux. Hide its window, restore the screen or switch sessions by project. The separate folder mini shell uses tmux. [Explore](https://kys42.github.io/agent-branch-office/#terminal)

**Memory and connections** · Inspect worktrees, PRs, reported usage limits and estimated session costs. Save a reply, copy a Markdown handoff, customize a pet or bring in colleagues from another computer. [Explore](https://kys42.github.io/agent-branch-office/#field-guide)

## Where the data goes

The desktop collector reads local session records and indexes them in SQLite. The browser demo uses sample sessions. Optional features make their own connections: Claude usage checks contact Anthropic, GitHub cards use your existing `gh` login, and multi-office sharing connects the peers you configure. The **session brief (beta, off by default)** sends recent messages of your sessions to the provider of the CLI you pick (Claude Code or Codex, with your existing login) to write a short brief of each; tool output is not sent. You can pause a provider or exclude a project in Settings.

The MCP server exposes read-only search, session details, bookmarks and handoffs over that same local index. Terminal replies and remote sharing have separate controls. [MCP setup](docs/development/MCP.md) · [Terminal support](docs/development/TERMINAL.md) · [Connect offices](docs/development/MULTI-OFFICE.md)

<a id="build"></a>

## Build from source

Use Node.js 24 or later. Open the app once to collect your local sessions.

```bash
git clone https://github.com/kys42/agent-branch-office.git
cd agent-branch-office
npm ci
npm run build
npm start
```

For a UI-only preview, run `npx vite --host 127.0.0.1` and open [the local sample office](http://127.0.0.1:5173/?demo&lang=en). Use `npm run dev` when you want to run the local collector alongside the UI.

[Architecture](docs/development/ARCHITECTURE.md) · [Session ingestion](docs/development/SESSION-INGESTION.md) · [Status policy](docs/golden/STATUS-POLICY.md) · [macOS signing and packaging](docs/development/MACOS-RELEASE.md) · [All documentation](docs/README.md)

**License** · [PolyForm Noncommercial 1.0.0](LICENSE.md). Source is available for noncommercial use. Bundled third-party materials retain [their own licenses](THIRD_PARTY_NOTICES.md).
