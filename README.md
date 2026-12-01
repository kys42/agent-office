<div align="center">

<img src="docs/images/en/desktop.gif" alt="A desk pet in the corner of the desktop opens its view menu, unfolds a row of pixel desks under the editor and terminal, expands a speech bubble, then switches to floor desks with project flags" width="100%" />

# Agent Office

### Your AI coding agents, working at tiny desks right on your desktop.

Agent Office turns the **real local sessions** of Claude Code, Codex and OpenClaw into pixel teammates.<br/>
A desk pet waits in the corner of your screen. Open its view menu and every teammate's desk rolls out along the bottom,<br/>
so you can see who's working, who's waiting on you, and what just finished without leaving your editor.

[![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-111?style=flat-square&logo=apple&logoColor=white)](#download)
[![Windows](https://img.shields.io/badge/Windows-x64%20preview-0b3a66?style=flat-square)](docs/development/WINDOWS.md)
[![Electron](https://img.shields.io/badge/Electron-44-2b2e3a?style=flat-square&logo=electron&logoColor=9feaf9)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19-20232a?style=flat-square&logo=react&logoColor=61dafb)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-1e3a5f?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![MCP](https://img.shields.io/badge/MCP-read--only-3b2f63?style=flat-square)](#-let-your-agents-read-the-office-mcp)
[![Local-first](https://img.shields.io/badge/data-stays%20on%20your%20computer-1f4d3a?style=flat-square)](#-local-first-by-design)
[![License: PolyForm Noncommercial](https://img.shields.io/badge/license-PolyForm%20Noncommercial-5b3a8c?style=flat-square)](#-license)

**[Homepage](https://kys42.github.io/agent-office/)** · **[Try the sample office in your browser](https://kys42.github.io/agent-office/demo/?demo&lang=en)** · **[Watch the 28-second desktop highlights](https://kys42.github.io/agent-office/assets/showcase/desktop-highlights-en.mp4)**

**English** · [한국어](README.ko.md)

</div>

---

<a id="download"></a>

## ⬇️ Download the desktop preview

| Computer | Download | Install |
| --- | --- | --- |
| macOS · Apple Silicon | [Signed and notarized DMG](https://github.com/kys42/agent-office/releases/download/v0.1.0-preview.1/Agent-Office-0.1.0-macOS-arm64-a32ca77.dmg) | Drag Agent Office to Applications. |
| Windows · x64 | [Portable ZIP · unsigned](https://github.com/kys42/agent-office/releases/download/v0.1.0-preview.1/Agent-Office-0.1.0-Windows-x64-a32ca77.zip) | Extract the whole folder, then open `Agent Office.exe`. |

[Release notes & SHA-256 checksums](https://github.com/kys42/agent-office/releases/tag/v0.1.0-preview.1) · [Windows feature support](docs/development/WINDOWS.md) · [Build from source](#build)

On launch, the packaged app checks GitHub for a newer stable release. The banner opens the release page, or you can skip that version. Installation stays manual. Turn off **Settings › General › Updates › Check for a new version on launch** and no request is sent.

## 👋 Your first visit

The first launch includes a four-step tour: meet your teammates, catch up on questions and results, try the desk pet, and make the office yours. Skip it or finish it once; it stays out of the way next time. **Guide** in the sidebar or the **⌘K** command palette opens the tour and feature guide again. Feature cards take you straight to character settings, Memory, Usage and other screens. The sample office has its own guide and does not complete your live-office tour.

## 🖥️ A team that lives on your desktop

Agent Office isn't another window to keep checking. It docks to your desktop, stays out of the way, and speaks up when something needs you. One team, four ways to keep it close:

<table>
  <tr>
    <td width="24%" align="center" valign="middle">
      <img src="docs/images/en/desk-pet.png" alt="Desk pet" /><br/>
      <sub><b>Desk pet</b><br/>waits in a corner and turns into whoever has news</sub>
    </td>
    <td width="76%" valign="middle">
      <img src="docs/images/en/desk-row.png" alt="Desk row" /><br/>
      <sub><b>Desk row</b> — the whole team along the bottom of your screen, at real size.</sub><br/><br/>
      <img src="docs/images/en/desk-floor.png" alt="Floor desks" /><br/>
      <sub><b>Floor desks</b> — even lower: just the desks standing on the screen edge, with a flag for each project.</sub><br/><br/>
      <img src="website/assets/showcase/tiny-en.webp" alt="Tiny desks" /><br/>
      <sub><b>Tiny desks</b> — shrink the row or floor to miniature desks with status dots and a compact tally.</sub>
    </td>
  </tr>
</table>

- 🐾 **A pet that knows the news** — when a session finishes or asks you something, the pet becomes that teammate: name tag, speech bubble, and a **!** when someone's calling. Click it to open their card, step through teammates, and drag it anywhere.
- 🪑 **The real office, in one row** — the same project zones, long shared desks for a branch, little helper desks for sub-agents. Arrows appear when the team outgrows the screen.
- 🚩 **Move a team by its flag** — drag a project sign or floor flag and its desks and helpers travel together. Positions are remembered; reset from the dock toolbar.
- 💬 **Bubbles you can act on** — live progress in plain words. Expand a bubble in place to read and copy the whole update, open its links in your browser, open the work card as a popup right there, or reply from the bubble (desktop, on by default).
- 🔥 **Alive, not a status light** — papers fly onto the desk when a request lands, the pile grows while it works, and long runs heat up from *Focused* to *In the zone* to *On fire*.
- 🫥 **Never in your way** — clicks on the transparent parts pass straight through to your editor. Hover a desk to pin it, or hide it until its next conversation.

<div align="center">
  <a href="https://kys42.github.io/agent-office/#desk-modes"><img src="website/assets/showcase/features-en.webp" alt="A working desktop with release notes, tiny teammates along the bottom and Coco's open conversation" width="82%" /></a><br/>
  <sub>Try the four modes on the <a href="https://kys42.github.io/agent-office/#desk-modes">homepage</a>: it mounts the app's real dock renderer with sample sessions.</sub>
</div>

## 🗨️ Popup conversations

Click a teammate and their conversation opens in a small window right next to the desk: what you asked, live progress and the final reply, each with its own label. No hunting for the right terminal tab.

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="website/assets/showcase/chat-en.webp" alt="Coco's popup card with the request, progress and final reply" /><br/>
      <b>The reply that just arrived</b><br/>
      Read the result, bookmark the line worth keeping, pin the card as its own window, or open the files it made from their output chips.
    </td>
    <td width="50%" valign="top">
      <img src="website/assets/showcase/reply-en.webp" alt="The same popup card with a follow-up drafted in the input box" /><br/>
      <b>Write the follow-up</b><br/>
      Send it straight to a connected terminal. Drafts are saved on this computer for each teammate, so you can visit someone else and come back to your unfinished text.
    </td>
  </tr>
</table>

## Why Agent Office?

When three agents are running in five terminals across two worktrees, the hard part isn't the code — it's **knowing what needs you right now**. Agent Office reads the session logs your tools already write, and gives every session a desk:

- 🙋 **Waiting on you** — a teammate raises a hand when a session asks a question or needs input.
- 📬 **Results to review** — a finished reply puts a dot on that teammate instead of scrolling away in a terminal; open their card or message them and it clears.
- ⌨️ **Working** — live progress shows up in speech bubbles, in plain words rather than raw tool names.
- ☕ **Standing by → Off duty** — after a reply a teammate stands by for 30 minutes, then rests. Four quiet hours later they clock off to the Lounge, and after a week to the Archive.

No hooks to install, no wrappers around your CLI, no cloud. Your sources are opened **read-only** — replying to a session is a separate desktop feature that you can turn off in Settings, and it only ever types what you send.

<div align="center">
  <img src="docs/images/en/office-map.png" alt="Projects as floor zones, sessions as pixel teammates at their desks" width="72%" /><br/>
  <sub>Projects become floor zones, branches and worktrees share long desks, sub-agents sit at small desks beside their parent.</sub>
</div>

## 🏢 The big office

When you want the whole picture, open the full office: every project on its own floor, a roster ordered by what needs you, and a work card for each teammate. The **Desk pet** button in the toolbar takes you straight back to your desktop dock.

<img src="docs/images/en/hero.gif" alt="Tour of the big office: opening a work card and searching with the command palette" width="100%" />

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/en/detail.png" alt="Work card" /><br/>
      <b>Work card</b><br/>
      Click any teammate for a side panel that never covers the office: linked PRs and issues at the top, then Chat, Details and Notes. Chat shows what you asked, live progress and the final reply; Details has branch & worktree, tokens, API-equivalent cost and the teammate's outputs.
      Chat drafts are saved on this computer for each session and shared with the popup card. A successful send clears only the text that was sent.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/en/palette.png" alt="Command palette" /><br/>
      <b>⌘K command palette & keyboard triage</b><br/>
      Jump to any teammate, record or command. <kbd>J</kbd>/<kbd>K</kbd> to move, <kbd>R</kbd> to read, <kbd>?</kbd> for every shortcut — plus a “while you were away” digest when you come back.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/en/lounge.png" alt="Lounge" /><br/>
      <b>Lounge & Archive</b><br/>
      Teammates with no new activity clock off to the sofas after 4 hours and move to the Archive after 7 days — both configurable. Pin anyone to keep them at their desk.
    </td>
    <td width="50%" valign="top">
      <b>One dot per teammate</b><br/>
      You can't tell from here whether you already read a reply in the terminal, so the office only tracks one thing: have you seen their latest result? A dot in the list and a mark on the desk say so — no counts. Opening their card, sending them a message or jumping to their terminal clears it. Bubbles stay up for 3 hours by default.
    </td>
  </tr>
</table>

### 💬 Jump in and reply

- One **Start a session** sheet starts a new session, continues a conversation or forks it, in **Orca**, **tmux**, macOS **Terminal**, the experimental **built-in terminal**, or as a copied command. Each place says up front whether it can take it and why not; the last one you picked is the default. Open it from a project's **+** or a work card's **Continue in a terminal** (the card's main button opens it when there is no terminal to jump to). Every start asks a native confirmation first. tmux keeps running after you close the terminal; it needs tmux and the agent's CLI.
- Claude Code sessions running in **Orca**, **tmux** or the built-in terminal get a *Jump to …* button on their work card.
- **Send to terminal** (desktop only, on by default) lets you follow up from the work card or a speech bubble's reply button. Turn it off in Settings any time; turning it back on asks you to confirm in a native dialog. Claude Code sessions get your text typed into their own terminal (queued for the current turn while working, held back while a permission prompt is open); live Codex CLI sessions receive it through `codex queue`.
- It never approves anything on its own. Answering questions, plan approvals and permission prompts from the work card is a separate opt-in (off by default, asked once per kind): the app presses the dialog's own keys only when the screen shows exactly one open call — the one on the card — and only for the one-time choice you press (allow once, deny, approve a plan with edits still asked); choices that keep allowing stay in the terminal. Otherwise it only types into Claude's own prompt (resting or mid-task, checked on screen right before Enter) in a session that owns its terminal, and tells you when it couldn't confirm delivery. How targets are verified: [Terminal connection](docs/development/TERMINAL.md).

## ⌨️ Built-in terminal (experimental)

<img src="website/assets/showcase/terminal-en.webp" alt="The terminal manager: sessions grouped by project on the left, Claude's keyboard tests running on the right" width="100%" />

Turn on **Settings › Terminal and answers › Built-in terminal (experimental)** to start Claude Code or Codex in the app's own terminal, without tmux or Orca (macOS and Linux). Conversations started there keep running when you close or hide their window, and replies from a card reach them like tmux.

- **Terminal manager** — one window lists running sessions by project with their nickname and latest message. <kbd>⌘1–9</kbd> selects, <kbd>⌘⇧[</kbd> <kbd>⌘⇧]</kbd> move, <kbd>⌘W</kbd> closes. Open it from the tiny-desk tally or the tray.
- **Feels like a Mac terminal** — Option/⌘ editing keys, clickable links, find, font size and file drop.
- **Restore, hide, end** — reopening a window restores the screen you were working in; ending stops the agent. Settings lists what's running in the background, with memory use.
- **Project mini shell** — open a small shell in a project's folder from its flag for quick commands. This one uses tmux.

## Everything else

| | |
| --- | --- |
| 🧭 **Real sessions, real names** | Native session titles first, project second. Continuations are merged; real forks and sub-agents keep their relationship. Rename a running Claude session from its card menu (sends `/rename`). |
| 🗂️ **Custom zones for monorepos** | Split the floor by worktree, folder, branch pattern (`team/lab-*`) or a single session — or just drag a teammate to another zone. |
| 🌿 **Git-aware desks** | Each desk shows the recorded branch/commit and, separately, what's checked out right now (`main · now`, `HEAD · commit`). |
| 🫥 **Hide a teammate** | The eye button hides a desk until their next real conversation. Questions and errors still break through. |
| 💭 **Bubbles with meaning** | My request, thinking, progress, final reply, needs your reply, needs a look — each has its own shape and expands in place. |
| 📋 **Select, copy & open links** | Drag across a bubble to select and copy its words, or copy a whole expanded bubble in one click. Web links in bubbles and the conversation open in your default browser (hover shows the real address); anything that isn't http(s) stays plain text. Right-click selected text for Copy / Select All, or a link for Open / Copy Link, in every window. |
| 🧾 **Many bubbles at once** | In a work card's chat, right-click a bubble (or use its hover button) for **Select from here**, then click where it ends to take everything between (Shift+click adjusts, Esc cancels). Copy them all with `You:` / teammate-name headers, or **Send to a teammate** to put them in another teammate's chat box as a draft — their card opens and you send it yourself. Tool logs and progress notes are included only when shown. |
| 📌 **Pin** | Keep a desk in the office no matter how long it's been quiet. |
| 🔎 **Search across tools** | One keyword search over Claude Code, Codex and OpenClaw history. |
| 🔖 **Message bookmarks** | Bookmark an important message in a conversation; Memory and the teammate’s Notes tab collect them with context and short annotations; open the conversation right at the saved message, or read the saved conversation in its own window beside the office while you work. |
| 📦 **Outputs** | Documents, pages and images a teammate newly created (md, html, pdf, csv, images…) and Claude Artifact links gather in the **Outputs** tab beside Memory, by project and teammate. Files that were only edited, and code, are left out. Each output also appears as a chip under the message that made it. Preview markdown in a reader window and HTML in a script-free sandbox, open in the default app, show in Finder or copy the path. |
| 🤝 **Handoff Markdown** | Bundle a session's notes, evidence and linked results into a Markdown handoff — preview, copy or save. |
| 📊 **Usage & cost** | Subscription limits for Claude and Codex on demand, plus per-session tokens and API-equivalent cost. |
| 🔗 **PR & issue cards** | GitHub links found in a session become cards with live title and state via your existing `gh` login. |
| 🎨 **Make them yours** | Choose each tool's default character in Settings, or personalize one colleague from its card: eight characters (including a slime, developer cat, pebble, retro robot and cloud), six colors, and small accessories. |
| 📱 **Mobile web & Android** | Optional: read the office and reply to sendable teammates from your phone over Tailscale. See [Mobile web](#mobile-web). |
| 🏘️ **Multi-office beta** | Optional: bring colleagues from your other computers onto one floor over LAN. See [Multi-office](#multi-office). |
| 🙈 **Privacy controls** | Hide screen content for screen sharing, exclude projects, pause collection per tool, reduce motion. |
| 🌐 **English & 한국어** | Follows your system language (English fallback). Switch any time in Settings. |

<a id="build"></a>

## 🚀 Build from source

> Built and tested on **Apple Silicon macOS** with **Node.js 24+**.

```bash
git clone https://github.com/kys42/agent-office.git
cd agent-office
npm ci
npm run build
npm start
```

Open the app once to collect your local sessions.

Just want to look around? Run only the UI with **synthetic demo data** (no collector), or use the [browser sample office](https://kys42.github.io/agent-office/demo/?demo&lang=en):

```bash
npx vite --host 127.0.0.1
# http://127.0.0.1:5173/?demo
```

For development with the local session collector:

```bash
npm run dev
# http://127.0.0.1:5173/?demo          demo office
# http://127.0.0.1:5173/?demo&lang=ko  demo office in Korean
# http://127.0.0.1:5173                your real sessions
```

<details>
<summary><b>Packaging (macOS DMG, Windows portable)</b></summary>

Package a local preview for testing:

```bash
npm run package:preview
open "release/Agent Office-darwin-arm64/Agent Office.app"
```

Preview builds use ad-hoc signing. Keep an installed signed app on the signed release path; replacing it with a preview can cause permission prompts again. For repeatable Developer ID signing and Apple notarization, see [macOS release setup](docs/development/MACOS-RELEASE.md).

Create an installer with `npm run package:dmg`, then verify the app installed from it with `npm run test:package`. Manual preview builds produce arm64 / Intel artifacts through [macOS DMG Preview](.github/workflows/macos-dmg.yml). Version tags use [macOS Signed Release](.github/workflows/macos-signed.yml) with configured signing credentials.

Windows: `npm ci` → `npm run package:win`, then open `Agent Office.exe` under `release/windows-*/`. This is an unsigned portable preview; see [Windows support and limits](docs/development/WINDOWS.md).

</details>

## 🧩 How it works

```mermaid
flowchart LR
  subgraph SRC["Your machine · read-only"]
    direction TB
    CC["Claude Code<br/>~/.claude/projects"]
    CX["Codex<br/>~/.codex/sessions + threads DB"]
    OC["OpenClaw<br/>~/.openclaw/agents SQLite / JSONL"]
  end
  subgraph WK["Collector · worker thread · every 5 s"]
    direction TB
    AD["Provider adapters"] --> OP["Office Observation<br/>Protocol v1"] --> PO["Office policy<br/>zones · status · results · lifecycle"]
  end
  CC & CX & OC --> AD
  PO --> DB[("office.sqlite<br/>+ FTS5")]
  PO --> UI["Pixel office<br/>Electron · browser"]
  DB --> MCP["Read-only MCP server"] --> AG["Your agents"]
```

Raw provider formats end at the adapters; the office only ever reads one shared protocol. Provider evidence, grouping and relationships, run state, notice lifetime, and what isn't supported yet are documented separately — see [Docs](#-docs).

- **Electron main → sandboxed preload IPC → worker thread.** The renderer never touches files, processes or Node APIs.
- **Observed, not assumed.** Status comes from what the logs show. A finished reply is never reported as “task done”, and a quiet session isn't declared dead.
- **Bounded by design.** The latest 120 sessions per tool by default (60–300 in Settings). Large files keep their head and tail plus the latest 180 events, and are marked as partial.

## 🔒 Local-first by design

- App data lives in `~/Library/Application Support/Agent Office/office.sqlite` on macOS (directory `0700`, DB `0600`). Your source sessions are **never modified**.
- Credentials are never copied into the app's database or UI. The **Usage** button sends your existing Claude OAuth credential — read in memory only — to Anthropic's fixed usage endpoint; Codex limits come from the installed CLI's read-only RPC.
- PR/issue lookups go through your existing `gh` login as read-only requests, and are skipped in demo and privacy modes.
- **Send to terminal** is on by default in the desktop app and can be turned off in Settings (turning it back on asks for confirmation). The choice is stored in the desktop profile (not the shared settings), and it is never exposed to the web preview or MCP.
- The built-in terminal, mobile web and multi-office are **off by default**. The built-in terminal host listens on a private local socket (`0700` directory, `0600` token); mobile web binds only to loopback or your Tailscale address and asks for an access code; multi-office connects only to the peers you configure.
- Excluding a project applies everywhere — office, search, handoff and MCP. It is a view policy, not deletion.
- *Hide screen content* masks what's on screen; it isn't OS-level capture blocking or encryption.

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Claude Code sessions (`/projects`) |
| `CODEX_HOME` | `~/.codex` | Codex sessions (`/sessions`) and threads DB |
| `OPENCLAW_STATE_DIR` | `~/.openclaw` | OpenClaw agents (`/agents`) |
| `AGENT_OFFICE_DATA_DIR` | `~/Library/Application Support/Agent Office` | App database |
| `AGENT_OFFICE_LOCALE` | system language | Force the collector language (`en` / `ko`) |

## 🤖 Let your agents read the office (MCP)

Agent Office ships a **read-only** MCP server over the same database, so an agent can look up what another agent did. Launch the app once to collect sessions, build, then add it to your tool's MCP config:

```json
{
  "mcpServers": {
    "agent-office": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/agent-office/dist-desktop/mcp.cjs"]
    }
  }
}
```

| Tool | What it does |
| --- | --- |
| `office_list_sessions` | List recorded sessions (records, not a guarantee they're running) |
| `office_search` | Keyword search across allowed session history |
| `office_get_session` | Session detail with evidence and partial-collection flags |
| `office_prepare_handoff` | Handoff Markdown for a given snapshot |
| `office_list_bookmarks` | Messages you bookmarked, with the request that led to each |

Requires Node 24+. If you moved the data directory, set `AGENT_OFFICE_DATA_DIR` for the MCP server too. Nothing is registered automatically, and existing configs are never overwritten. Search results are untrusted reference material — not instructions. A Codex TOML example lives in the [MCP guide](docs/development/MCP.md).

<a id="mobile-web"></a>

## 📱 Mobile web over Tailscale

Turn on **Settings › Mobile web** in the desktop app, pick your Tailscale address (port 4321 by default), and open it on your phone with the access code shown there. Pick a teammate by office, project, status or search, read the conversation, and send to teammates the desktop app can already send to. It is off by default, binds only to loopback or a Tailscale IPv4 address, and stops when the app quits. Details: [Mobile web](docs/development/MOBILE-WEB.md).

A small [Android app](docs/development/ANDROID.md) wraps the same mobile web, keeps your address, and can show optional final-reply notifications (off by default).

For development, `npm run preview` still serves a [local preview](http://127.0.0.1:4319/) (`?demo` for the demo office). It serves your real session content, so keep it on loopback or scope access with your tailnet ACLs.

<a id="multi-office"></a>

## 🏘️ Multi-office beta (desktop, opt-in)

The same app can combine observations from directly connected offices over LAN, so colleagues on your other computers share one floor, marked by computer. It is off by default, uses a separate HTTPS API and peer configuration, and keeps remote content out of the local database. Sending to, or starting sessions on, a remote office needs separate permission on that office. See [setup, isolation, and limitations](docs/development/MULTI-OFFICE.md). `npm run start:beta` opens the worktree build with an isolated development profile.

## 🌐 Languages

English is the default and the fallback; Korean is fully supported. With **System language** (the default setting) the app follows your OS, and you can switch under **Settings → Language** at any time. Add `?lang=en` or `?lang=ko` to a preview URL to pin a language. The [homepage](https://kys42.github.io/agent-office/) has [English](https://kys42.github.io/agent-office/) and [Korean](https://kys42.github.io/agent-office/ko/) editions.

All copy lives in typed catalogs under [`src/shared/i18n/locales`](src/shared/i18n/locales) — English is the source of truth and TypeScript enforces that every other language has exactly the same keys. Adding a language is one new folder plus one line in [`src/shared/i18n/index.ts`](src/shared/i18n/index.ts).

## 🧪 Development

```bash
npm test                         # parsers, status, usage, policy, storage, i18n
npm run typecheck
npm run test:ui                  # Playwright (starts npm run dev if needed)
npm run test:desktop             # after build: Electron / IPC / desk pet & desk row windows, synthetic fixture
npm run test:mcp                 # after build: MCP stdio contract
node scripts/screenshots.mjs     # README screenshots from demo data, en + ko (needs npm run dev)
node scripts/readme-hero.mjs en  # big-office tour GIF (needs npm run dev + ffmpeg)
node scripts/readme-desktop.mjs en  # desktop scene PNG + GIF (needs npm run dev + ffmpeg)
```

The capture scripts read `SCREENSHOT_URL` (default `http://127.0.0.1:5173`) if your dev server runs on another port. Homepage images and the desktop film have their own tooling: see [website/README.md](website/README.md).

Local Electron smokes open their windows behind your work and never take focus (`AGENT_OFFICE_QUIET`). Steps that check real OS focus, and `test:cards`, run only in CI or with `AGENT_OFFICE_FOCUS_TESTS=1`.

Tests use synthetic data and never modify your sources; only the live-connection UI smoke test reads local history.

## 🗺️ Roadmap

Not built yet, and deliberately not faked in the UI: automatic approvals, answering Codex prompts, controlling sessions outside Orca, tmux and the built-in terminal, model-based summaries and semantic search, scheduled retros, teammates that grow over time, account-based remote sync, and auto-update.

## 📄 License

Agent Office is **source-available for noncommercial use only**, under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). Personal projects, study, research, hobby use and noncommercial organizations are welcome. **Commercial use is not permitted.**

Third-party code, fonts and assets bundled with the app keep their own licenses — see [Third-party notices](THIRD_PARTY_NOTICES.md).

## 📚 Docs

The design docs are currently written in Korean.

[Docs map](docs/README.md) · [Project context & decisions](docs/golden/PROJECT-CONTEXT.md) · [Golden office policy](docs/golden/GOLDEN-OFFICE-POLICY.md) · [Status policy](docs/golden/STATUS-POLICY.md) · [Feature policy](docs/golden/FEATURE-POLICY.md) · [Observation protocol v1](docs/golden/OFFICE-OBSERVATION-PROTOCOL.md) · [Session ingestion](docs/development/SESSION-INGESTION.md) · [Architecture](docs/development/ARCHITECTURE.md) · [Terminal connection](docs/development/TERMINAL.md) · [Built-in terminal host](docs/development/TERM-HOST.md) · [Popup cards](docs/development/POPUP-CARDS.md) · [Usage & workspace](docs/development/USAGE-AND-WORKSPACE.md) · [QA log](docs/development/QA.md) · [Third-party notices](THIRD_PARTY_NOTICES.md)

<div align="center">
<br/>
<sub>Made with 🧡 for everyone running more agents than they have monitors.</sub>
</div>
