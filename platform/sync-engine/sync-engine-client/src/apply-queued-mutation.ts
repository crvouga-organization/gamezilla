import { assert } from '@platform/assert-shared/singleton';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { schedulePipelinedCommit } from '@platform/sql-client-shared/interface';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@platform/sql-client-shared/statement-cache';
import { runSqlStatements } from '@platform/sql-client-shared/statements';
import sql, { type Sql } from '@platform/sql-shared/sql';
import { retrySqlBounded } from '@platform/sql-shared/sql-batches';
import type {
  Mutation,
  MutationEnv,
} from '@platform/sync-engine-shared/mutations-types';
import { LocalWriteReplay } from '@platform/sync-engine-shared/predicted-write';
import type {
  AstMutationFallback,
  WrappedMutationDb,
  WriteCaptureSnapshot,
} from '@platform/sync-engine-shared/write-capture';
import { wrapMutationDbWithFallback } from '@platform/sync-engine-shared/write-capture';
import {
  type CoalescedLocalWrite,
  createCoalescedLocalWrite,
  createPendingChoiceGate,
  ReobservedPendingChoice,
} from '@platform/sync-engine-snapshots-client/coalesced-local-write';
import { linkMutationBlobs } from '@platform/sync-engine-snapshots-client/mutation-blob-links';
import {
  type ChangeTiming,
  type JoinedChange,
  joinedChangeSql,
  type OpenQueue,
  readOpenChange,
  takeIn,
} from '@platform/sync-engine-snapshots-client/take-in-change';
import { waitsUntil } from '@platform/sync-engine-snapshots-client/waiting-changes';
import type { CreateId } from '@platform/uuid-shared/create-id';
import { assertUuid } from '@platform/uuid-shared/uuid';
import { createUuidV7 } from '@platform/uuid-shared/uuid-v7';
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
  readonly waitsUntil?: string | null;
};

function buildStoreMutationChoiceSql(
  choice: StoredMutationChoice
): Sql<unknown> {
  const seqExpr =
    choice.seq === undefined
      ? sql`(SELECT COALESCE(MAX(seq), 0) + 1 FROM sync_engine_mutations WHERE client_id = ${choice.clientId})`
      : sql`${choice.seq}`;
  return sql`
    INSERT INTO sync_engine_mutations (
      id, name, args, client_id, seq, origin_traceparent,
      origin_session_id, origin_build_sha, optimistic_writes, waits_until,
      created_at, updated_at, deleted_at
    ) VALUES (
      ${choice.id}, ${choice.name}, ${JSON.stringify(choice.args)},
      ${choice.clientId}, ${seqExpr}, ${choice.originTraceparent},
      ${choice.originSessionId}, ${choice.originBuildSha}, ${choice.optimisticWrites ? 1 : 0}, ${choice.waitsUntil ?? null},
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

function reobservedOutcome(mutationId: string): QueuedMutationOutcome {
  return {
    mutationId,
    capture: { tables: [], ids: {}, images: {} },
    reobserved: true,
  };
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
  readonly open: Promise<OpenQueue<A>>;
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

function ownChangeSql<A>(
  { args, mutationId, createdAt }: Attempt<A>,
  timing: ChangeTiming
): Sql<unknown> {
  return buildStoreMutationChoiceSql({
    id: mutationId,
    name: args.mutation.name,
    args: args.value,
    clientId: args.clientId,
    originTraceparent: args.originTraceparent,
    originSessionId: args.originSessionId,
    originBuildSha: args.originBuildSha,
    createdAt,
    deletedAt: null,
    optimisticWrites: timing.writes,
    waitsUntil: timing.waitsUntil,
  });
}

type Queued<A> = {
  readonly wrapped: WrappedMutationDb;
  readonly value: A;
  readonly joined: JoinedChange<A> | null;
  readonly isUrgent: boolean;
};

function choiceSql<A>(
  attempt: Attempt<A>,
  { wrapped, value: nextValue, joined, isUrgent }: Queued<A>
): readonly Sql<unknown>[] {
  const capture = wrapped.getCapture();
  const { args, createdAt, nowMs } = attempt;
  const value = joined?.args ?? nextValue;
  const timing = {
    waitsUntil: isUrgent ? null : waitsUntil(args.mutation, value, nowMs),
    writes: capture.tables.length > 0 || joined?.optimisticWrites === true,
  };
  return [
    joined === null || joined.replacedId !== undefined
      ? ownChangeSql({ ...attempt, args: { ...args, value } }, timing)
      : joinedChangeSql(joined, createdAt, timing),
    ...buildOptimisticOwnRowStatements(
      attempt.tx,
      joined?.id ?? attempt.mutationId,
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

async function runOnto<A>(
  attempt: Attempt<A>,
  db: SqlClient,
  given: MutationEnv
): Promise<Queued<A>> {
  const { mutation, value } = attempt.args;
  let isUrgent = false;
  const env = {
    ...given,
    shareSoon: () => {
      isUrgent = true;
    },
  };
  const wrapped = wrapMutationDbWithFallback(db, env, attempt.loadAst);
  if (mutation.execution !== 'server')
    await mutation.run({ tx: wrapped.tx, env }, value);
  const shared = await takeIn({ tx: db, env }, mutation, await attempt.open, {
    args: value,
    mutationId: attempt.mutationId,
  });
  if (shared.joined === null) await linkMutationBlobs(db, blobLink(attempt));
  return { wrapped, value: shared.args, joined: shared.joined, isUrgent };
}

function outcome<A>(
  attempt: Attempt<A>,
  { wrapped, joined }: Queued<A>
): QueuedMutationOutcome {
  return {
    mutationId: joined?.id ?? attempt.mutationId,
    capture: wrapped.getCapture(),
    reobserved: false,
  };
}

async function writeCoalesced<A>(
  attempt: Attempt<A>,
  coalesced: CoalescedLocalWrite
): Promise<QueuedMutationOutcome> {
  propagateRequestMeta(attempt.tx, coalesced);
  bindTxToDb(coalesced, attempt.tx);
  const queued = await runOnto(attempt, coalesced, {
    ...attempt.args.env,
    coalescedLocalWrite: true,
  });
  await runSqlStatements(coalesced, choiceSql(attempt, queued));
  await coalesced.finish();
  return outcome(attempt, queued);
}

async function writeDirect<A>(
  attempt: Attempt<A>
): Promise<QueuedMutationOutcome> {
  const queued = await runOnto(attempt, attempt.tx, attempt.args.env);
  await postMutationTail(attempt.tx, choiceSql(attempt, queued));
  return outcome(attempt, queued);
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
  const open = readOpenChange(
    input.tx,
    input.args.clientId,
    input.args.mutation
  );
  void open.catch(() => undefined);
  const attempt: Attempt<A> = {
    tx: input.tx,
    args: {
      ...input.args,
      env: { ...input.args.env, now: () => new Date(nowMs) },
    },
    mutationId,
    createdAt,
    nowMs,
    loadAst: input.loadAst,
    open,
  };
  const coalesced = createCoalescedLocalWrite(input.tx, gate);
  try {
    return await writeCoalesced(attempt, coalesced);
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
  await coalesced.undo();
  attachRequestReadScope(input.tx);
  return writeDirect(attempt);
}
