/**
 * Every agent the office knows, in the order screens list them. Schemas, settings, filters and
 * the collector's connectors all derive from this one list: a new agent is added here (and in
 * its adapters), never as one more literal scattered through call sites. A module of its own
 * (no imports), so schemas anywhere can take it without pulling in the shared types' runtime.
 */
export const PROVIDER_IDS = ['claude', 'codex', 'openclaw', 'antigravity'] as const;
export type Provider = (typeof PROVIDER_IDS)[number];
