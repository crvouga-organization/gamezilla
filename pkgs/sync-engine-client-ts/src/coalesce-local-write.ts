import type {
  RunResult,
  SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { schedulePipelinedCommit } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Sql } from '@pkgs/sql-root-shared-ts/sql';
import {
  createPredictedWriteSlot,
  LocalWriteReplay,
  type PredictedWriteSlot,
  predictedWriteRows,
} from '@pkgs/sync-engine-shared-ts/predicted-write';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';

type RunEntry = {
  readonly kind: 'run';
  readonly statement: Sql<unknown>;
  real: RunResult | null;
};

type QueryEntry = {
  readonly kind: 'query';
  readonly statement: Sql<QueryRow>;
  readonly slot: PredictedWriteSlot;
};

type BufferedEntry = RunEntry | QueryEntry;

export type CoalescedLocalWrite = SqlClient & {
  finish(): Promise<void>;
};

function isWriteSql(text: string): boolean {
  const trimmed = text.trimStart();
  if (/^(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(trimmed)) return true;
  return (
    /^WITH\b/i.test(trimmed) &&
    /\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(trimmed)
  );
}

function predictedRun(entry: RunEntry): RunResult {
  return {
    get changes() {
      if (entry.real !== null) return entry.real.changes;
      throw new LocalWriteReplay();
    },
    get lastInsertRowid() {
      if (entry.real !== null) return entry.real.lastInsertRowid;
      throw new LocalWriteReplay();
    },
  };
}

function postRuns(
  raw: SqlClient,
  group: readonly RunEntry[]
): Promise<unknown> {
  if (group.length > 1 && raw.runBatch !== undefined) {
    return raw.runBatch(group.map((entry) => entry.statement));
  }
  return Promise.all(
    group.map((entry) =>
      raw.run(entry.statement).then((result) => {
        entry.real = result;
      })
    )
  );
}

function postQuery(raw: SqlClient, entry: QueryEntry): Promise<void> {
  entry.slot.posted = true;
  return raw.query(entry.statement).then((rows) => {
    entry.slot.real = rows;
    for (const follow of entry.slot.follows) follow(rows);
    entry.slot.resolveReady(rows);
  });
}

function postEntries(
  raw: SqlClient,
  entries: readonly BufferedEntry[]
): Promise<unknown>[] {
  const pending: Promise<unknown>[] = [];
  const runs: RunEntry[] = [];
  const flushRuns = (): void => {
    if (runs.length === 0) return;
    pending.push(postRuns(raw, runs.splice(0, runs.length)));
  };
  for (const entry of entries) {
    if (entry.kind === 'run') {
      runs.push(entry);
      continue;
    }
    flushRuns();
    pending.push(postQuery(raw, entry));
  }
  flushRuns();
  return pending;
}

function flushThen<T>(
  pending: Promise<unknown>[],
  read: Promise<T>
): Promise<T> {
  if (pending.length === 0) return read;
  return Promise.all(pending).then(() => read);
}

export function createCoalescedLocalWrite(raw: SqlClient): CoalescedLocalWrite {
  const buffer: BufferedEntry[] = [];
  let finished = false;
  const flushBuffer = (): Promise<unknown>[] =>
    postEntries(raw, buffer.splice(0, buffer.length));
  const client: CoalescedLocalWrite = {
    connect: () => raw.connect(),
    disconnect: () => raw.disconnect(),
    prepare: (query) => raw.prepare(query),
    transaction: (fn) => fn(client),
    query: <T extends QueryRow>(query: Sql<T>) => {
      if (finished) return raw.query(query);
      if (isWriteSql(query.sql)) {
        const slot = createPredictedWriteSlot();
        buffer.push({ kind: 'query', statement: query, slot });
        return Promise.resolve(predictedWriteRows<T>(slot));
      }
      const pending = flushBuffer();
      return flushThen(pending, raw.query(query));
    },
    run: (query) => {
      if (finished) return raw.run(query);
      if (!isWriteSql(query.sql)) {
        const pending = flushBuffer();
        return flushThen(pending, raw.run(query));
      }
      const entry: RunEntry = { kind: 'run', statement: query, real: null };
      buffer.push(entry);
      return Promise.resolve(predictedRun(entry));
    },
    finish: async () => {
      if (finished) return;
      finished = true;
      const pending = flushBuffer();
      schedulePipelinedCommit(client);
      await Promise.all(pending);
    },
  };
  return client;
}

function startStatements(
  tx: SqlClient,
  statements: readonly Sql<unknown>[]
): Promise<unknown>[] {
  if (statements.length > 1 && tx.runBatch !== undefined) {
    return [tx.runBatch(statements)];
  }
  return statements.map((statement) => tx.run(statement));
}

export async function postMutationTail(
  tx: SqlClient,
  statements: readonly Sql<unknown>[]
): Promise<void> {
  const pending = startStatements(tx, statements);
  schedulePipelinedCommit(tx);
  await Promise.all(pending);
}
