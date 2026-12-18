import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import {
  attachRequestReadScope,
  propagateRequestMeta,
} from '@pkgs/sql-client-root-shared-ts/statement-cache';
import { runSqlStatements } from '@pkgs/sql-client-root-shared-ts/statements';
import sql, { type Sql } from '@pkgs/sql-root-shared-ts/sql';
import { retrySqlBounded } from '@pkgs/sql-root-shared-ts/sql-batches';
import type {
  Mutation,
  MutationEnv,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { LocalWriteReplay } from '@pkgs/sync-engine-shared-ts/predicted-write';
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
import {
  createCoalescedLocalWrite,
  postMutationTail,
} from './coalesce-local-write';
import { bindTxToDb } from './merge-upsert';
import { buildOptimisticOwnRowStatements } from './optimistic-own-rows';
import { buildStoreMutationChoiceSql } from './store-mutation-choice';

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
  attempt: Attempt<A>
): Promise<QueuedMutationOutcome> {
  const coalesced = createCoalescedLocalWrite(attempt.tx);
  propagateRequestMeta(attempt.tx, coalesced);
  bindTxToDb(coalesced, attempt.tx);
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
}): Promise<QueuedMutationOutcome> {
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
    return await writeCoalesced(attempt);
  } catch (error) {
    if (!(error instanceof LocalWriteReplay)) throw error;
  }
  return writeDirect(attempt);
}
