import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type {
  RunResult,
  SqlClient,
} from '@pkgs/sql-client-root-shared-ts/interface';
import { schedulePipelinedCommit } from '@pkgs/sql-client-root-shared-ts/interface';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { runSqlStatements } from '@pkgs/sql-client-root-shared-ts/statements';
import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';
import { retrySqlBounded } from '@pkgs/sql-root-shared-ts/sql-batches';
import {
  markCoalescedLocalWrite,
  unmarkCoalescedLocalWrite,
} from '@pkgs/sync-engine-shared-ts/coalesced-local-write';
import type {
  Mutation,
  MutationEnv,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import {
  createPredictedWriteSlot,
  LocalWriteReplay,
  type PredictedWriteSlot,
  predictedWriteRows,
} from '@pkgs/sync-engine-shared-ts/predicted-write';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import type {
  AstMutationFallback,
  WrappedMutationDb,
  WriteCaptureSnapshot,
} from '@pkgs/sync-engine-shared-ts/write-capture';
import { wrapMutationDbWithFallback } from '@pkgs/sync-engine-shared-ts/write-capture';
import { linkMutationBlobs } from '@pkgs/sync-engine-snapshots-client-ts/mutation-blob-links';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
import { assertUuid } from '@pkgs/uuid-shared-ts/uuid';
import { createUuidV7 } from '@pkgs/uuid-shared-ts/uuid-v7';
import { bindTxToDb } from './merge-upsert';
import { buildOptimisticOwnRowStatements } from './optimistic-own-rows';

export type StoredMutationChoice = {
  readonly id: string;
  readonly name: string;
  readonly args: unknown;
  readonly clientId: string;
  readonly seq?: number | undefined;
  readonly optimisticWrites: boolean;
  readonly originTraceparent: string | null;
  readonly originSessionId: string | null;
  readonly originBuildSha: string | null;
  readonly createdAt: string;
  readonly deletedAt: string | null;
};

export function buildStoreMutationChoiceSql(
  choice: StoredMutationChoice
): Sql<unknown> {
  const seqExpr =
    choice.seq === undefined
      ? sql`(SELECT COALESCE(MAX(seq), 0) + 1 FROM sync_engine_mutations WHERE client_id = ${choice.clientId})`
      : sql`${choice.seq}`;
  return sql`
    INSERT INTO sync_engine_mutations (
      id, name, args, client_id, seq, origin_traceparent,
      origin_session_id, origin_build_sha, optimistic_writes,
      created_at, updated_at, deleted_at
    ) VALUES (
      ${choice.id}, ${choice.name}, ${JSON.stringify(choice.args)},
      ${choice.clientId}, ${seqExpr}, ${choice.originTraceparent},
      ${choice.originSessionId}, ${choice.originBuildSha}, ${choice.optimisticWrites ? 1 : 0},
      ${choice.createdAt}, ${choice.createdAt}, ${choice.deletedAt}
    )
  `;
}

export async function storeMutationChoice(
  tx: SqlClient,
  choice: StoredMutationChoice
): Promise<void> {
  await tx.run(buildStoreMutationChoiceSql(choice));
}

export async function storeLocalRefusal(
  tx: SqlClient,
  choice: StoredMutationChoice,
  failure: {
    readonly code: string;
    readonly message: string;
    readonly meta: Readonly<Record<string, unknown>> | undefined;
  }
): Promise<void> {
  await storeMutationChoice(tx, choice);
  await tx.run(sql`
    INSERT INTO sync_engine_write_rejections (
      id, mutation_id, client_id, code, message, meta,
      created_at, updated_at, deleted_at, acknowledged
    ) VALUES (
      ${`local:${choice.id}`}, ${choice.id}, ${choice.clientId},
      ${failure.code}, ${failure.message}, ${failure.meta === undefined ? null : JSON.stringify(failure.meta)},
      ${choice.createdAt}, ${choice.createdAt}, ${null}, ${0}
    )
  `);
}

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

class ReobservedPendingChoice extends Error {
  constructor(readonly mutationId: string) {
    super('reobserved pending choice');
    this.name = 'ReobservedPendingChoice';
  }
}

type PendingChoiceGate = {
  settled: boolean;
  existing: string | null;
  readonly promise: Promise<string | null>;
};

function createPendingChoiceGate(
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

function reobservedOutcome(mutationId: string): QueuedMutationOutcome {
  return {
    mutationId,
    capture: { tables: [], ids: {}, images: {} },
    reobserved: true,
  };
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

function createCoalescedLocalWrite(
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

function startStatements(
  tx: SqlClient,
  statements: readonly Sql<unknown>[]
): Promise<unknown>[] {
  if (statements.length > 1 && tx.runBatch !== undefined) {
    return [tx.runBatch(statements)];
  }
  return statements.map((statement) => tx.run(statement));
}

async function postMutationTail(
  tx: SqlClient,
  statements: readonly Sql<unknown>[]
): Promise<void> {
  const pending = startStatements(tx, statements);
  schedulePipelinedCommit(tx);
  await Promise.all(pending);
}

export type QueueMutationArgs<A> = {
  readonly db: SqlClient;
  readonly mutation: Mutation<A>;
  readonly value: A;
  readonly env: MutationEnv;
  readonly clientId: string;
  readonly createId: CreateId;
  readonly originTraceparent: string | null;
  readonly originSessionId: string | null;
  readonly originBuildSha: string | null;
};

export type QueuedMutationOutcome = {
  readonly mutationId: string;
  readonly capture: WriteCaptureSnapshot;
  readonly reobserved: boolean;
};

type Attempt<A> = {
  readonly tx: SqlClient;
  readonly args: QueueMutationArgs<A>;
  readonly mutationId: string;
  readonly createdAt: string;
  readonly nowMs: number;
  readonly loadAst: () => Promise<AstMutationFallback>;
};

function mintMutationId(createId: CreateId, nowMs: number): string {
  const mutationId = createUuidV7(nowMs, createId());
  assertUuid(mutationId, 'sync_engine_mutations id must be a UUID');
  return mutationId;
}

export async function nextUniqueMutationId(
  tx: SqlClient,
  createId: CreateId,
  nowMs: number
): Promise<string> {
  const seen = new Set<string>();
  const allocated = await retrySqlBounded(4096, async (attempt) => {
    const mutationId = mintMutationId(createId, nowMs);
    if (seen.has(mutationId)) {
      assert.fail('sync_engine createId returned a duplicate', {
        table: 'sync_engine_mutations',
        mutationId,
        attempt,
      });
    }
    seen.add(mutationId);
    const existing = await tx.query(sql<{ id: string }>`
      SELECT id FROM sync_engine_mutations WHERE id = ${mutationId} LIMIT 1
    `);
    return existing.length === 0
      ? { done: true, value: mutationId }
      : { done: false };
  });
  if (allocated !== undefined) return allocated;
  assert.fail('sync_engine mutation ID allocator produced collisions', {
    table: 'sync_engine_mutations',
    attempts: 4096,
    uniqueGenerated: seen.size,
  });
}

function choiceSql<A>(
  attempt: Attempt<A>,
  wrapped: WrappedMutationDb
): readonly Sql<unknown>[] {
  const capture = wrapped.getCapture();
  const { args, mutationId, createdAt } = attempt;
  return [
    buildStoreMutationChoiceSql({
      id: mutationId,
      name: args.mutation.name,
      args: args.value,
      clientId: args.clientId,
      originTraceparent: args.originTraceparent,
      originSessionId: args.originSessionId,
      originBuildSha: args.originBuildSha,
      createdAt,
      deletedAt: null,
      optimisticWrites: capture.tables.length > 0,
    }),
    ...buildOptimisticOwnRowStatements(
      attempt.tx,
      mutationId,
      capture,
      createdAt
    ),
  ];
}

function blobLink<A>(attempt: Attempt<A>) {
  return {
    mutationId: attempt.mutationId,
    args: attempt.args.value,
    acceptsBlobs: attempt.args.mutation.execution === 'server',
    nowMs: attempt.nowMs,
  };
}

function outcome(
  mutationId: string,
  wrapped: WrappedMutationDb
): QueuedMutationOutcome {
  return {
    mutationId,
    capture: wrapped.getCapture(),
    reobserved: false,
  };
}

async function writeCoalesced<A>(
  attempt: Attempt<A>,
  gate?: PendingChoiceGate
): Promise<QueuedMutationOutcome> {
  const coalesced = createCoalescedLocalWrite(attempt.tx, gate);
  propagateRequestMeta(attempt.tx, coalesced);
  bindTxToDb(coalesced, attempt.tx);
  markCoalescedLocalWrite(coalesced);
  try {
    const wrapped = wrapMutationDbWithFallback(
      coalesced,
      attempt.args.env,
      attempt.loadAst
    );
    await attempt.args.mutation.run(
      { tx: wrapped.tx, env: attempt.args.env },
      attempt.args.value
    );
    await linkMutationBlobs(coalesced, blobLink(attempt));
    await runSqlStatements(coalesced, choiceSql(attempt, wrapped));
    await coalesced.finish();
    return outcome(attempt.mutationId, wrapped);
  } finally {
    unmarkCoalescedLocalWrite(coalesced);
  }
}

async function writeDirect<A>(
  attempt: Attempt<A>
): Promise<QueuedMutationOutcome> {
  const wrapped = wrapMutationDbWithFallback(
    attempt.tx,
    attempt.args.env,
    attempt.loadAst
  );
  await attempt.args.mutation.run(
    { tx: wrapped.tx, env: attempt.args.env },
    attempt.args.value
  );
  await linkMutationBlobs(attempt.tx, blobLink(attempt));
  await postMutationTail(attempt.tx, choiceSql(attempt, wrapped));
  return outcome(attempt.mutationId, wrapped);
}

export async function writeQueuedMutation<A>(input: {
  readonly tx: SqlClient;
  readonly args: QueueMutationArgs<A>;
  readonly attempt: number;
  readonly loadAst: () => Promise<AstMutationFallback>;
  readonly pendingChoice?: Promise<string | null>;
}): Promise<QueuedMutationOutcome> {
  const gate =
    input.pendingChoice === undefined
      ? undefined
      : createPendingChoiceGate(input.pendingChoice);
  const nowDate = input.args.env.now();
  const nowMs = nowDate.getTime();
  const mutationId =
    input.attempt === 0
      ? mintMutationId(input.args.createId, nowMs)
      : await nextUniqueMutationId(input.tx, input.args.createId, nowMs);
  const createdAt = nowDate.toISOString();
  attachRequestReadScope(input.tx);
  const attempt: Attempt<A> = {
    tx: input.tx,
    args: input.args,
    mutationId,
    createdAt,
    nowMs,
    loadAst: input.loadAst,
  };
  try {
    return await writeCoalesced(attempt, gate);
  } catch (error) {
    if (error instanceof ReobservedPendingChoice) {
      return reobservedOutcome(error.mutationId);
    }
    if (gate !== undefined) {
      const existing = gate.settled ? gate.existing : await gate.promise;
      if (existing !== null) return reobservedOutcome(existing);
    }
    if (!(error instanceof LocalWriteReplay)) throw error;
  }
  return writeDirect(attempt);
}
