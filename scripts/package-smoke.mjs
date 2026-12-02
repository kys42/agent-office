import { _electron as electron } from 'playwright';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { quietEnv } from './quiet-smoke.mjs';
const started = Date.now();
const app = await electron.launch({
  executablePath:
    'release/Agent Branch Office-darwin-arm64/Agent Branch Office.app/Contents/MacOS/Agent Branch Office',
  timeout: 30000,
  // Antigravity reads an empty folder of its own: this smoke never collects the machine's ~/.gemini.
  env: {
    ...process.env,
    ...quietEnv,
    AGENT_OFFICE_GEMINI_DIR: path.join(os.tmpdir(), `office-package-smoke-gemini-${process.pid}`),
  },
});
try {
  const page = await app.firstWindow();
  const summary = await page.evaluate(async () => {
    const s = await window.office.refresh();
    return {
      total: s.sessions.length,
      providers: s.connectors.map((c) => ({
        provider: c.provider,
        state: c.state,
        count: c.count,
      })),
      counts: Object.fromEntries(
        ['claude', 'codex', 'openclaw'].map((p) => [
          p,
          s.sessions.filter((x) => x.provider === p).length,
        ]),
      ),
    };
  });
  // The three agents this smoke's machine is set up with; Antigravity may or may not be there.
  assert.equal(
    summary.providers.filter(
      (x) => x.state === 'connected' && ['claude', 'codex', 'openclaw'].includes(x.provider),
    ).length,
    3,
  );
  assert.equal(Object.values(summary.counts).filter((x) => x > 0).length, 3);
  console.log(
    JSON.stringify({ ok: true, packagedApp: true, elapsedMs: Date.now() - started, ...summary }),
  );
} finally {
  await app.close();
}
