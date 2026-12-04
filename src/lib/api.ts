import type { OfficeAPI } from '../shared/types';
import type { SnapshotMessage } from '../shared/snapshot-patch';
import { parseArtifact } from '../shared/office';
import { m } from '../shared/i18n';
import { agyResumeCommand } from '../shared/antigravity';
import { webLink } from '../shared/links';
import { isPageHidden, onPageVisibility } from './visibility';
declare global {
  interface Window {
    office?: OfficeAPI;
  }
}
const rpc = async (method: string, ...args: unknown[]) => {
  const r = await fetch('/api/rpc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Agent-Office': '1' },
    body: JSON.stringify({ method, args }),
    ...(method === 'snapshot' && { signal: AbortSignal.timeout(15000) }),
  });
  const data = await r.json();
  if (!r.ok || data.error) throw new Error(data.error ?? m().shared.api.checkConnection);
  return data.result;
};
export const isDesktop = !!window.office;
export const api: OfficeAPI = window.office ?? {
  quotas: () => rpc('quotas'),
  snapshot: () => rpc('snapshot'),
  detail: (id, page) => rpc('detail', id, page),
  visit: (id) => rpc('visit', id),
  notices: (receipts, action) => rpc('notices', receipts, action),
  readReplies: (sessionId, asOf) => rpc('readReplies', sessionId, asOf),
  returnToOffice: (id) => rpc('returnToOffice', id),
  artifacts: (id) => rpc('artifacts', id),
  openArtifact: async (url) => {
    const artifact = parseArtifact(url);
    if (artifact) window.open(artifact.url, '_blank', 'noopener,noreferrer');
  },
  openLink: async (url) => {
    const link = webLink(url);
    if (link) window.open(link, '_blank', 'noopener,noreferrer');
  },
  copyText: (text) => navigator.clipboard.writeText(text),
  refresh: () => rpc('refresh'),
  patch: (id, p) => rpc('patch', id, p),
  veil: (ids, on) => rpc('veil', ids, on),
  pin: (ids, on) => rpc('pin', ids, on),
  reorderSeats: (ids) => rpc('reorderSeats', ids),
  search: (q, p) => rpc('search', q, p),
  bookmarks: (query) => rpc('bookmarks', query),
  bookmark: (sessionId, eventId, note) => rpc('bookmark', sessionId, eventId, note),
  unbookmark: (id) => rpc('unbookmark', id),
  unbookmarkMessage: (sessionId, eventId) => rpc('unbookmarkMessage', sessionId, eventId),
  bookmarkNote: (id, note) => rpc('bookmarkNote', id, note),
  bookmarkById: (id) => rpc('bookmarkById', id),
  // Listed only: the web preview never opens or reads an output (#350).
  outputs: (query) => rpc('outputs', query),
  brief: (sessionId) => rpc('brief', sessionId),
  briefRefresh: (sessionId) => rpc('briefRefresh', sessionId),
  briefUsage: () => rpc('briefUsage'),
  handoff: (id, r) => rpc('handoff', id, r),
  preferences: (p) => rpc('preferences', p),
  subscribe: (cb, since, health) => {
    // Polls only while the tab is visible, and says which version it holds: an office that did
    // not change answers in a few bytes, one that did sends only what changed.
    let active = true,
      running = false;
    const poll = async () => {
      if (running || isPageHidden()) return;
      running = true;
      try {
        const held = since?.();
        const m: SnapshotMessage | { unchanged: true } = await rpc(
          'snapshot',
          held?.epoch ?? null,
          held?.version ?? null,
        );
        if (active) {
          if (!('unchanged' in m)) cb(m);
          health?.(null);
        }
      } catch {
        if (active) health?.(m().shared.api.checkConnection);
      } finally {
        running = false;
      }
    };
    const t = setInterval(poll, 5000);
    const stop = onPageVisibility(() => void poll());
    return () => {
      active = false;
      clearInterval(t);
      stop();
    };
  },
  window: async (action, id) => {
    if (action === 'mini') {
      location.hash = 'mini';
      location.reload();
    } else if (action === 'main') {
      location.hash = id ? `session=${encodeURIComponent(id)}` : '';
      location.reload();
    }
  },
  reveal: async () => {
    throw new Error(m().shared.api.revealDesktopOnly);
  },
  resume: async (id) => {
    const s = await rpc('detail', id);
    if (s.provider === 'antigravity') {
      const command = agyResumeCommand(String(s.nativeId));
      if (!command) throw new Error(m().launch.antigravityApp);
      return command;
    }
    return s.provider === 'claude'
      ? `claude --resume '${String(s.nativeId).replace(/'/g, "'\\''")}'`
      : s.nativeId;
  },
  exportFile: async (name, content) => {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  },
};
