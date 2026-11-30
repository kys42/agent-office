# Agent Office

[한국어](README.ko.md) · [Homepage](https://kys42.github.io/agent-office/) · [Try the sample office](https://kys42.github.io/agent-office/demo/?demo&lang=en)

[![Agent Office. Your agents, under one roof. Three pixel teammates work in a lamp-lit studio.](website/assets/cover-en.png)](https://kys42.github.io/agent-office/)

**Know which agent needs you while you stay in your editor.** Agent Office reads the sessions Claude Code, Codex and OpenClaw already keep on your computer. Each session gets a desk. A question rises above the teammate who asked it, and a finished reply stays marked until you review it.

## Get the desktop preview

| Computer | Download | Install |
| --- | --- | --- |
| macOS · Apple Silicon | [Signed and notarized DMG](https://github.com/kys42/agent-office/releases/download/v0.1.0-preview.1/Agent-Office-0.1.0-macOS-arm64-a32ca77.dmg) | Drag Agent Office to Applications. |
| Windows · x64 | [Portable ZIP · unsigned](https://github.com/kys42/agent-office/releases/download/v0.1.0-preview.1/Agent-Office-0.1.0-Windows-x64-a32ca77.zip) | Extract the whole folder, then open `Agent Office.exe`. |

[Release notes & SHA-256 checksums](https://github.com/kys42/agent-office/releases/tag/v0.1.0-preview.1) · [Windows feature support](docs/development/WINDOWS.md) · [Watch the 36-second tour](https://kys42.github.io/agent-office/assets/office-tour-en.mp4)

## A desk, a floor, a conversation

[![A sample editor with a row of agents along the desktop edge.](website/assets/desktop-en.webp)](https://kys42.github.io/agent-office/#workspace)

- **At the screen edge** — keep one desk pet in the corner. Unfold it to see the team, expand a speech bubble to read an update, or open a work card without leaving the desktop.
- **On the office floor** — projects occupy their own zones. Branches share desks and helpers sit beside their parent. Pin a teammate or let quiet sessions move to the lounge and archive on your schedule.
- **In a work card** — read your request, progress and final reply separately. Follow a linked PR, find the worktree, open a generated document or send a follow-up to a supported terminal.
- **Across sessions** — search conversations, bookmark a useful answer and copy a Markdown handoff. Check reported Claude or Codex limits and a session’s API-equivalent cost estimate.

## Where the data goes

The desktop collector reads local session records and indexes them in SQLite. The browser demo uses sample sessions. Optional features make their own connections: Claude usage checks contact Anthropic, GitHub cards use your existing `gh` login, and multi-office sharing connects the peers you configure. You can pause a provider or exclude a project in Settings.

The MCP server exposes read-only search, session details, bookmarks and handoffs over that same local index. Terminal replies and remote sharing have separate controls. [MCP setup](docs/development/MCP.md) · [Terminal support](docs/development/TERMINAL.md) · [Connect offices](docs/development/MULTI-OFFICE.md)

<a id="build"></a>

## Build from source

Use Node.js 24 or later. Open the app once to collect your local sessions.

```bash
git clone https://github.com/kys42/agent-office.git
cd agent-office
npm ci
npm run build
npm start
```

For a UI-only preview, run `npx vite --host 127.0.0.1` and open [the local sample office](http://127.0.0.1:5173/?demo&lang=en). Use `npm run dev` when you want to run the local collector alongside the UI.

[Architecture](docs/development/ARCHITECTURE.md) · [Session ingestion](docs/development/SESSION-INGESTION.md) · [Status policy](docs/golden/STATUS-POLICY.md) · [macOS signing and packaging](docs/development/MACOS-RELEASE.md) · [All documentation](docs/README.md)

**License** · [PolyForm Noncommercial 1.0.0](LICENSE.md). Source is available for noncommercial use. Bundled third-party materials retain [their own licenses](THIRD_PARTY_NOTICES.md).
