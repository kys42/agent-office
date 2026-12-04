import {
  codexOriginCache,
  codexTarget,
  findCodexThread,
  isCodexThreadLoaded,
  queueToCodex,
  readCodexOrigin,
} from './codex-queue.js';
import {
  desktopThreadState,
  type DesktopThreadState,
  sendToCodexDesktop,
} from './codex-desktop.js';
import { defaultTerminalDeps, TerminalInputError, type TerminalDeps } from './terminals.js';
import type { TerminalHost } from './terminal-host.js';
import type { TerminalTarget } from '../src/shared/types.js';
import { m } from '../src/shared/i18n/index.js';

export interface CodexDestination {
  threadId: string;
  transport: 'queue' | 'desktop';
}
const origin = codexOriginCache();
const cache = new Map<string, { at: number; value: Promise<DesktopThreadState> }>();
export async function findCodexDestination(
  nativeId: string,
  sourcePath?: string,
  options: { fresh?: boolean; deps?: TerminalDeps } = {},
): Promise<CodexDestination | null> {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(nativeId) ||
    !sourcePath
  )
    return null;
  const known = await (options.fresh || options.deps
    ? readCodexOrigin(sourcePath)
    : origin(sourcePath));
  if (!known || known.subagent) return null;
  const deps = options.deps ?? defaultTerminalDeps();
  const queue = async (): Promise<CodexDestination | null> =>
    !deps.queueBinary || (await deps.queueBinary())
      ? { threadId: nativeId, transport: 'queue' }
      : null;
  if (known.originator === 'codex-tui')
    return (await findCodexThread(nativeId, sourcePath, options)) ? queue() : null;
  if (known.originator !== 'Codex Desktop') return null;
  const home = (options.deps ?? defaultTerminalDeps()).codexHome;
  const key = `${home}\0${nativeId}`;
  let entry = cache.get(key);
  if (!entry || options.fresh || options.deps || Date.now() - entry.at > 3000) {
    entry = { at: Date.now(), value: desktopThreadState(home, nativeId) };
    cache.set(key, entry);
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
  }
  const state = await entry.value;
  if (state === 'ready') return { threadId: nativeId, transport: 'desktop' };
  if (state === 'offline' && (await isCodexThreadLoaded(nativeId, options))) return queue();
  return null;
}
export function codexDestinationTarget(
  destination: CodexDestination | null,
  host?: TerminalHost,
): TerminalTarget {
  if (destination?.transport !== 'desktop') {
    const target = codexTarget(host, !!destination);
    return destination ? { ...target, images: codexImages(destination.transport) } : target;
  }
  return {
    kind: 'codex',
    label: 'Codex Desktop',
    status: 'desktop',
    canSend: true,
    canFocus: false,
    desktop: true,
    queues: false,
    images: codexImages('desktop'),
  };
}
/**
 * How images reach each Codex transport: Codex Desktop takes them as local image items; the CLI
 * queue takes text only, so they go as file paths in it.
 */
export const codexImages = (transport: CodexDestination['transport']) =>
  transport === 'desktop' ? ('attach' as const) : ('path' as const);
/**
 * Whether the session's record will show the send as a request. Codex records a message's text
 * only (image items are not text), so images alone to Codex Desktop leave no request there; the
 * queue gets their paths as text.
 */
export const codexRecordsRequest = (
  destination: CodexDestination,
  text: string,
  images: readonly string[],
) => !!text.trim() || (images.length > 0 && destination.transport !== 'desktop');
export async function sendToCodex(
  destination: CodexDestination,
  text: unknown,
  deps = defaultTerminalDeps(),
  beforeSend: () => void | Promise<void> = () => {},
  images: readonly string[] = [],
) {
  if (destination.transport === 'desktop')
    return sendToCodexDesktop(
      deps.codexHome,
      destination.threadId,
      text,
      15000,
      beforeSend,
      undefined,
      images,
    );
  try {
    await beforeSend();
    return await queueToCodex(destination, text, deps, images);
  } catch (error) {
    if (error instanceof TerminalInputError) throw error;
    throw new TerminalInputError(
      (error as NodeJS.ErrnoException).code === 'ENOENT'
        ? m().desktop.terminal.codexMissing
        : m().desktop.terminal.codexUnconfirmed,
    );
  }
}
