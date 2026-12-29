import { assert } from '@platform/assert-shared/singleton';
import type {
  RunResult,
  SqlClient,
} from '@platform/sql-client-shared/interface';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import type { Sql } from '@platform/sql-shared/sql';
import {
  createPredictedWriteSlot,
  LocalWriteReplay,
  type PredictedWriteSlot,
  predictedWriteRows,
} from '@platform/sync-engine-shared/predicted-write';
import type { QueryRow } from '@platform/sync-engine-shared/v2';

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

type CoalescedLocalWrite = SqlClient & {
  finish(): Promise<void>;
};

export class ReobservedPendingChoice extends Error {
  constructor(readonly mutationId: string) {
    assert.nonEmptyString(
      mutationId,
      'reobserved pending choice requires mutation id'
    );
    super('reobserved pending choice');
    this.name = 'ReobservedPendingChoice';
  }
}

export type PendingChoiceGate = {
  settled: boolean;
  existing: string | null;
  readonly promise: Promise<string | null>;
};

export function createPendingChoiceGate(
  pendingChoice: Promise<string | null>
): PendingChoiceGate {
  const gate: PendingChoiceGate = {
    settled: false,
    existing: null,
    promise: pendingChoice.then((existing) => {
      gate.settled = true;
      gate.existing = existing;
      return existing;
    }),
  };
  void gate.promise.catch(() => undefined);
  return gate;
}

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
  read: () => Promise<T>
): Promise<T> {
  if (pending.length === 0) return read();
  return Promise.all(pending).then(read);
}

function flushBufferedWithGate(
  raw: SqlClient,
  buffer: BufferedEntry[],
  gate: PendingChoiceGate | undefined
): Promise<unknown>[] {
  if (buffer.length === 0) return [];
  const entries = buffer.splice(0, buffer.length);
  if (gate === undefined) return postEntries(raw, entries);
  if (gate.settled) {
    if (gate.existing !== null) {
      return [Promise.reject(new ReobservedPendingChoice(gate.existing))];
    }
    return postEntries(raw, entries);
  }
  return [
    gate.promise.then((existing) => {
      if (existing !== null) throw new ReobservedPendingChoice(existing);
      return Promise.all(postEntries(raw, entries));
    }),
  ];
}

async function finishBufferedWithGate(
  raw: SqlClient,
  client: SqlClient,
  buffer: BufferedEntry[],
  gate: PendingChoiceGate | undefined
): Promise<void> {
  if (gate !== undefined) {
    const existing = gate.settled ? gate.existing : await gate.promise;
    if (existing !== null) throw new ReobservedPendingChoice(existing);
  }
  const pending = postEntries(raw, buffer.splice(0, buffer.length));
  schedulePipelinedCommit(client);
  await Promise.all(pending);
}

export function createCoalescedLocalWrite(
  raw: SqlClient,
  gate?: PendingChoiceGate
): CoalescedLocalWrite {
  const buffer: BufferedEntry[] = [];
  let finished = false;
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
      const pending = flushBufferedWithGate(raw, buffer, gate);
      return flushThen(pending, () => raw.query(query));
    },
    run: (query) => {
      if (finished) return raw.run(query);
      if (!isWriteSql(query.sql)) {
        const pending = flushBufferedWithGate(raw, buffer, gate);
        return flushThen(pending, () => raw.run(query));
      }
      const entry: RunEntry = { kind: 'run', statement: query, real: null };
      buffer.push(entry);
      return Promise.resolve(predictedRun(entry));
    },
    finish: async () => {
      if (finished) return;
      finished = true;
      await finishBufferedWithGate(raw, client, buffer, gate);
    },
  };
  return client;
}
