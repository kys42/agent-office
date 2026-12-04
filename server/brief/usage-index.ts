// JSONL remains the append-only source shared with existing collectors. Index only complete
// lines and commit their byte cursor with the aggregates, so interrupted imports can resume.
import { fstatSync } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  aggregateBriefUsage,
  BRIEF_ENGINES,
  type BriefUsageRecord,
  type BriefUsageSummary,
  type BriefUsageTotals,
} from '../../src/shared/brief.js';

const DAY = 86_400_000;
const fields = [
  'runs',
  'failed',
  'inputTokens',
  'outputTokens',
  'cachedTokens',
  'costUsd',
  'uncosted',
];
const columns = fields.join(',');
const placeholders = fields.map(() => '?').join(',');
const sums = fields
  .map((f) => (f === 'costUsd' ? 'sum(costUsd)' : `coalesce(sum(${f}),0)`) + ' AS ' + f)
  .join(',');
const update = fields
  .map((f) =>
    f === 'costUsd'
      ? 'costUsd=CASE WHEN costUsd IS NULL AND excluded.costUsd IS NULL THEN NULL ELSE coalesce(costUsd,0)+coalesce(excluded.costUsd,0) END'
      : `${f}=${f}+excluded.${f}`,
  )
  .join(',');

function prepare(db: DatabaseSync) {
  db.exec(`PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS checkpoint(id INTEGER PRIMARY KEY, file TEXT, offset INTEGER);
    CREATE TABLE IF NOT EXISTS buckets(day INTEGER, engine TEXT, ${columns}, PRIMARY KEY(day,engine));
    CREATE TABLE IF NOT EXISTS events(at INTEGER, ${columns});
    CREATE INDEX IF NOT EXISTS event_time ON events(at);`);
}
function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
async function indexLedger(db: DatabaseSync, file: FileHandle) {
  const checkpoint = db.prepare('SELECT file,offset FROM checkpoint WHERE id=1');
  const { identity, size, offset } = transaction(db, () => {
    // Read the file size under the same lock as the cursor. A newer import may
    // have consumed an append while we waited, which must not look like a truncation.
    const stat = fstatSync(file.fd, { bigint: true });
    const identity = `${stat.dev}:${stat.ino}`;
    const size = Number(stat.size);
    const last = checkpoint.get();
    if (last?.file === identity && Number(last.offset) <= size)
      return { identity, size, offset: Number(last.offset) };
    db.exec('DELETE FROM events; DELETE FROM buckets');
    db.prepare('INSERT OR REPLACE INTO checkpoint VALUES(1,?,0)').run(identity);
    return { identity, size, offset: 0 };
  });
  let cursor = offset;
  if (cursor >= size) return;
  const insert = db.prepare(`INSERT INTO events VALUES(?,${placeholders})`);
  const add = db.prepare(
    `INSERT INTO buckets VALUES(?,?,${placeholders}) ON CONFLICT(day,engine) DO UPDATE SET ${update}`,
  );
  let tail = Buffer.alloc(0);
  const stream = file.createReadStream({ start: cursor, end: size - 1, autoClose: false });
  for await (const chunk of stream) {
    const data = Buffer.concat([tail, chunk]);
    const end = data.lastIndexOf(10) + 1;
    tail = data.subarray(end);
    if (!end) continue;
    const imported = transaction(db, () => {
      const last = checkpoint.get();
      if (last?.file !== identity) return false;
      // Another collector can have committed part (or all) of this chunk.
      const skip = Math.max(0, Number(last.offset) - cursor);
      if (skip >= end) return true;
      for (const line of data.toString('utf8', skip, end).split('\n')) {
        if (!line) continue;
        let r: BriefUsageRecord;
        try {
          r = JSON.parse(line);
        } catch {
          continue;
        }
        if (
          !r ||
          !BRIEF_ENGINES.includes(r.engine) ||
          !Number.isFinite(r.at) ||
          ![r.inputTokens, r.outputTokens, r.cachedTokens, r.costUsd ?? 0].every(Number.isFinite)
        )
          continue;
        const values = [
          1,
          r.ok ? 0 : 1,
          r.inputTokens,
          r.outputTokens,
          r.cachedTokens,
          r.costUsd ?? null,
          r.costUsd == null ? 1 : 0,
        ];
        insert.run(r.at, ...values);
        add.run(Math.floor(r.at / DAY), r.engine, ...values);
        add.run(-1, r.engine, ...values);
      }
      db.prepare('UPDATE checkpoint SET offset=? WHERE id=1').run(cursor + end);
      return true;
    });
    if (!imported) break;
    cursor += end;
  }
}

export async function briefUsageSummary(dir: string, now: number): Promise<BriefUsageSummary> {
  const summary = aggregateBriefUsage([], now);
  const file = await open(path.join(dir, 'usage.jsonl'), 'r').catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    },
  );
  if (!file) return summary;
  try {
    const db = new DatabaseSync(path.join(dir, 'usage-index.sqlite'));
    try {
      prepare(db);
      await indexLedger(db, file);
      const totals = (query: string, ...args: (number | string)[]) =>
        ({
          ...db.prepare(`SELECT ${sums} FROM (${query})`).get(...args),
        }) as unknown as BriefUsageTotals;
      const since = (at: number) => {
        const day = Math.floor(at / DAY);
        return totals(
          `SELECT ${columns} FROM buckets WHERE day>? UNION ALL SELECT ${columns} FROM events WHERE at>=? AND at<?`,
          day,
          at,
          (day + 1) * DAY,
        );
      };
      db.exec('BEGIN');
      const midnight = new Date(now);
      midnight.setHours(0, 0, 0, 0);
      summary.today = since(midnight.getTime());
      summary.week = since(now - 7 * DAY);
      summary.all = totals('SELECT * FROM buckets WHERE day=-1');
      for (const engine of BRIEF_ENGINES)
        summary.byEngine[engine] = totals(
          'SELECT * FROM buckets WHERE day=-1 AND engine=?',
          engine,
        );
      db.exec('COMMIT');
      return summary;
    } finally {
      db.close();
    }
  } finally {
    await file.close();
  }
}
