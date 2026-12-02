import {
  appendFileSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  BRIEF_ENGINES,
  migrateBrief,
  sessionBriefSchema,
  type BriefUsageRecord,
  type SessionBrief,
} from '../../src/shared/brief.js';

const PROVIDERS = new Set(['claude', 'codex', 'openclaw']);
const hash = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 32);
/**
 * A session's file name: its native id when that is a plain file name, else a readable prefix
 * and a hash (so no id can name a path outside the folder).
 */
function fileName(rest: string) {
  if (/^[A-Za-z0-9._-]{1,120}$/.test(rest) && !rest.startsWith('.')) return `${rest}.json`;
  return `${rest.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 60)}-${hash(rest).slice(0, 16)}.json`;
}

/**
 * Briefs on disk: one JSON document per session, `<data>/briefs/<provider>/<session>.json`
 * (versioned, validated on every read and write), plus `usage.jsonl` (one line per run).
 * Nothing is created until the first brief or run is written, so a person who never turns the
 * beta on never gets the folder.
 */
export class BriefStore {
  constructor(readonly dir: string) {}
  private ensure(dir = this.dir) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  /** Where one session's brief lives (the provider is the session id's prefix). */
  file(sessionId: string) {
    const at = sessionId.indexOf(':');
    const provider = at > 0 ? sessionId.slice(0, at) : '';
    return PROVIDERS.has(provider)
      ? path.join(this.dir, provider, fileName(sessionId.slice(at + 1)))
      : path.join(this.dir, 'other', fileName(sessionId));
  }
  /** Where the first version kept it (one hashed file per session, no provider folder). */
  private legacyFile(sessionId: string) {
    return path.join(this.dir, `${hash(sessionId)}.json`);
  }
  read(sessionId: string): SessionBrief | null {
    try {
      return migrateBrief(JSON.parse(readFileSync(this.file(sessionId), 'utf8')), sessionId);
    } catch {
      /* none yet, or unreadable: try the first version's file */
    }
    try {
      const old = migrateBrief(
        JSON.parse(readFileSync(this.legacyFile(sessionId), 'utf8')),
        sessionId,
      );
      if (old) this.write(old);
      return old;
    } catch {
      return null;
    }
  }
  write(brief: SessionBrief) {
    const valid = sessionBriefSchema.parse(brief);
    const file = this.file(brief.sessionId);
    this.ensure(path.dirname(file));
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(valid, null, 1), { mode: 0o600 });
    renameSync(temp, file);
  }
  /** The message a session was last automatically tried with (success or not), or null. */
  attempt(sessionId: string): string | null {
    try {
      const v = JSON.parse(
        readFileSync(this.file(sessionId).replace(/\.json$/, '.attempt'), 'utf8'),
      );
      return typeof v?.eventId === 'string' ? v.eventId : null;
    } catch {
      return null;
    }
  }
  writeAttempt(sessionId: string, eventId: string) {
    const file = this.file(sessionId).replace(/\.json$/, '.attempt');
    this.ensure(path.dirname(file));
    writeFileSync(file, JSON.stringify({ eventId }), { mode: 0o600 });
  }
  /**
   * One collector at a time writes a session's brief: a desktop app and a dev collector on the
   * same data folder never both bill the same messages. A claim older than `staleMs` (a crash)
   * is taken over.
   */
  claim(sessionId: string, staleMs: number, now = Date.now()): (() => void) | null {
    const lock = this.file(sessionId).replace(/\.json$/, '.lock');
    this.ensure(path.dirname(lock));
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        closeSync(openSync(lock, 'wx', 0o600));
        return () => {
          try {
            unlinkSync(lock);
          } catch {
            /* already gone */
          }
        };
      } catch {
        try {
          if (now - statSync(lock).mtimeMs < staleMs) return null;
          unlinkSync(lock);
        } catch {
          /* raced with its owner: try once more */
        }
      }
    }
    return null;
  }
  /**
   * Changes whenever any collector on this data finished a run (its usage line is appended,
   * whether or not a brief came of it): the size and time of the ledger.
   */
  revision(): string {
    try {
      const st = statSync(path.join(this.dir, 'usage.jsonl'));
      return `${st.size}:${Math.floor(st.mtimeMs)}`;
    } catch {
      return '0';
    }
  }
  appendUsage(record: BriefUsageRecord) {
    this.ensure();
    appendFileSync(path.join(this.dir, 'usage.jsonl'), `${JSON.stringify(record)}\n`, {
      mode: 0o600,
    });
  }
  usage(): BriefUsageRecord[] {
    let text: string;
    try {
      text = readFileSync(path.join(this.dir, 'usage.jsonl'), 'utf8');
    } catch {
      return [];
    }
    const out: BriefUsageRecord[] = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line) as BriefUsageRecord;
        if (typeof r.at === 'number' && BRIEF_ENGINES.includes(r.engine)) out.push(r);
      } catch {
        /* a torn last line */
      }
    }
    return out;
  }
}
