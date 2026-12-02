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
  normalizeBrief,
  type BriefUsageRecord,
  type SessionBrief,
} from '../../src/shared/brief.js';

/**
 * Briefs on disk, one JSON file per session under `<data>/briefs/`, plus `usage.jsonl` (one line
 * per run). Nothing is created until the first brief or run is written, so a person who never
 * turns the beta on never gets the folder.
 */
export class BriefStore {
  constructor(readonly dir: string) {}
  private file(sessionId: string) {
    return path.join(
      this.dir,
      `${createHash('sha256').update(sessionId).digest('hex').slice(0, 32)}.json`,
    );
  }
  private ensure() {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
  }
  read(sessionId: string): SessionBrief | null {
    try {
      const raw = JSON.parse(readFileSync(this.file(sessionId), 'utf8')) as SessionBrief;
      const content = normalizeBrief(raw.content);
      if (
        raw.sessionId !== sessionId ||
        !content ||
        typeof raw.updatedAt !== 'number' ||
        typeof raw.sourceEventId !== 'string' ||
        typeof raw.sourceAt !== 'number' ||
        !BRIEF_ENGINES.includes(raw.engine)
      )
        return null;
      return { ...raw, content, model: typeof raw.model === 'string' ? raw.model : '' };
    } catch {
      return null;
    }
  }
  write(brief: SessionBrief) {
    this.ensure();
    const file = this.file(brief.sessionId);
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(brief), { mode: 0o600 });
    renameSync(temp, file);
  }
  /**
   * One collector at a time writes a session's brief: a desktop app and a dev collector on the
   * same data folder never both bill the same messages. A claim older than `staleMs` (a crash)
   * is taken over.
   */
  claim(sessionId: string, staleMs: number, now = Date.now()): (() => void) | null {
    this.ensure();
    const lock = this.file(sessionId).replace(/\.json$/, '.lock');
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
