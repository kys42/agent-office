# Antigravity fixtures (synthetic)

Made by hand from the formats documented by public readers, not copied from any real
conversation (see `server/adapters/antigravity.ts` for the sources). The conversation list
DB (`conversation_summaries.db`) is built by `tests/antigravity.test.ts` at run time.

- `cli/`: an `agy` home (`~/.gemini/antigravity-cli`).
  - `1b6a3f0e-2d4c-4e8a-9b1f-7c2d3e4f5a61`: a finished turn with a tool call, a repeated step, a torn line and a step with no
    index; a `task.md` artifact.
  - `2c7b4a1f-3e5d-4f9b-8c2a-8d3e4f5a6b72`: a turn whose last step is still `RUNNING`.
  - `5fae7d4c-6b8a-4c2e-9f5d-b06b7c8d9ea5`: a subagent (its parent is `1b6a3f0e-2d4c-4e8a-9b1f-7c2d3e4f5a61` in the list DB).
- `app/`: an older Antigravity app home (`~/.gemini/antigravity`).
  - `3d8c5b2a-4f6e-4a0c-9d3b-9e4f5a6b7c83`: brain artifacts only (no transcript).
  - `4e9d6c3b-5a7f-4b1d-8e4c-af5a6b7c8d94`: only `conversations/4e9d6c3b-5a7f-4b1d-8e4c-af5a6b7c8d94.pb` (encrypted in the real app; here
    placeholder bytes that must never be read).
