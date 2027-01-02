import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { forgetReads } from '@platform/sync-engine-shared/define-mutation';
import {
  isMutationError,
  mutationErrorToFailure,
} from '@platform/sync-engine-shared/failures';
import {
  managedInsertColumns,
  managedUpdatedAtIso,
} from '@platform/sync-engine-shared/managed-columns';
import type {
  MutationDb,
  MutationEnv,
  MutationFailure,
  MutationReadAheadAuth,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import { isServerMutation } from '@platform/sync-engine-shared/mutations-types';
import { mutationAppliedId } from '@platform/sync-engine-shared/tables';
import {
  skipRowCapture,
  topicMapCtxFromEnv,
} from '@platform/sync-engine-shared/topic-map';
import type { WrappedMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import { wrapMutationDb } from '@platform/sync-engine-shared/wrap-mutation-db';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import {
  acceptServerMutation,
  conflictsWithAcceptedOperation,
} from './accept-server-mutation';
import { claimAppliedInTxn, startClaimInTxn } from './claim-applied-mutation';
import { mapConstraintError } from './map-constraint-error';
import type {
  MutationRow,
  ReplayAuth,
  ReplayMutationDeps,
  ReplayOutcome,
} from './replay-mutation';
import { buildReplayMutationEnv } from './replay-mutation-env';
import {
  type PreparedMutationInput,
  preparseMutationInput,
  SingleMutationRollback,
} from './replay-mutation-input';
import {
  armSaveWave,
  armSaveWaveRecord,
  invalidateSaveWavePrefetch,
  prefetchSaveWaveTopics,
  resetSaveWaveMutation,
} from './save-wave';
import { storedReplayVerdict } from './stored-replay-verdict';

export type { PreparedMutationInput };
export { preparseMutationInput, SingleMutationRollback };

type SettledReplayDeps = Omit<ReplayMutationDeps, 'auth'> & {
  readonly auth: ReplayAuth;
};

type SettledLogDeps = Pick<SettledReplayDeps, 'now' | 'createId' | 'auth'>;

type AppendRejected = (args: {
  readonly txc: Pick<SqlClient, 'run'>;
  readonly deps: SettledLogDeps;
  readonly m: MutationRow;
}) => Promise<void>;

export type ReplayTxnHooks = {
  readonly settleAuth: (
    auth: ReplayAuth | Promise<ReplayAuth>
  ) => Promise<ReplayAuth>;
  readonly rememberPersisted: (
    txc: Pick<SqlClient, 'run'>,
    deps: SettledReplayDeps,
    m: MutationRow
  ) => Promise<void>;
  readonly appendRejected: AppendRejected;
  readonly recordMutationRejection: (
    deps: Pick<ReplayMutationDeps, 'serverDb' | 'now' | 'createId' | 'auth'>,
    m: MutationRow,
    failure: MutationFailure
  ) => Promise<void>;
};

export async function recordRejectedInTxn(args: {
  readonly txc: Pick<SqlClient, 'query' | 'run'>;
  readonly m: MutationRow;
  readonly failure: MutationFailure;
  readonly deps: SettledLogDeps;
  readonly claimed?: boolean;
  readonly appendRejected: AppendRejected;
}): Promise<void> {
  const ownsMarker =
    args.claimed === true ||
    (await claimAppliedInTxn({
      txc: args.txc,
      deps: args.deps,
      m: args.m,
      clientId: args.deps.auth.deviceId,
      status: 'rejected',
    }));
  if (!ownsMarker) return;
  const rejection = managedInsertColumns(args.deps.createId, args.deps.now);
  const metaJson =
    args.failure.meta !== undefined ? JSON.stringify(args.failure.meta) : null;
  const writes: Promise<unknown>[] = [
    args.appendRejected({
      txc: args.txc,
      deps: args.deps,
      m: args.m,
    }),
    args.txc.run(sql`
      INSERT INTO sync_engine_write_rejections (
        id, mutation_id, client_id, code, message, meta,
        created_at, updated_at, deleted_at, acknowledged
      ) VALUES (
        ${rejection.id},
        ${args.m.id},
        ${args.deps.auth.deviceId},
        ${args.failure.code},
        ${args.failure.message},
        ${metaJson},
        ${rejection.created_at},
        ${rejection.updated_at},
        ${null},
        ${0}
      )
    `),
  ];
  if (args.claimed === true) {
    writes.push(
      args.txc.run(sql`
        UPDATE sync_engine_mutations_applied
        SET status = ${'rejected'}, updated_at = ${managedUpdatedAtIso(args.deps.now)}
        WHERE id = ${mutationAppliedId(args.m.id)}
      `)
    );
  }
  await Promise.all(writes);
}

function clientMs(createdAt: string, serverNowMs: number): number {
  const parsedCreatedMs = Date.parse(createdAt);
  if (!Number.isFinite(parsedCreatedMs)) return serverNowMs;
  return Math.min(parsedCreatedMs, serverNowMs + 5 * 60_000);
}

function wrappedMutationTx(
  deps: SettledReplayDeps,
  wrapped: WrappedMutationDb,
  auth: ReplayAuth,
  mutationId: string
): MutationDb {
  return (
    deps.wrapMutationTx?.({ tx: wrapped.tx, auth, mutationId }) ?? wrapped.tx
  );
}

function startAuthorize(input: {
  readonly deps: SettledReplayDeps;
  readonly m: MutationRow;
  readonly parsedValue: unknown;
  readonly tx: MutationDb;
  readonly env: MutationEnv;
}): Promise<unknown> {
  const authorizeP =
    input.deps.authorize?.({
      name: input.m.name,
      args: input.parsedValue,
      tx: input.tx,
      env: input.env,
      serverNow: () => new Date(input.deps.now()),
    }) ?? Promise.resolve();
  void authorizeP.catch(() => undefined);
  return authorizeP;
}

async function finishAppliedMutation(args: {
  readonly txc: Pick<SqlClient, 'query' | 'run'>;
  readonly deps: SettledReplayDeps;
  readonly m: MutationRow;
  readonly mutation: NonNullable<MutationRegistry[string]>;
  readonly parsedValue: unknown;
  readonly tx: MutationDb;
  readonly env: MutationEnv;
  readonly wrapped: WrappedMutationDb;
  readonly hooks: ReplayTxnHooks;
}): Promise<ReplayOutcome> {
  let observability: Promise<void> | undefined;
  if (args.mutation.sealsAtWrite === true) {
    const record = () => {
      observability = args.hooks.rememberPersisted(args.txc, args.deps, args.m);
      void observability.catch(() => undefined);
    };
    if (args.deps.sealWrites === true) {
      armSaveWave(args.txc, topicMapCtxFromEnv(args.env), record);
    } else {
      armSaveWaveRecord(args.txc, record);
    }
  }
  const capture = await applyOrAccept(args);
  if (observability === undefined) {
    if (args.deps.deferRecord !== undefined) {
      args.deps.deferRecord(() =>
        args.hooks.rememberPersisted(args.txc, args.deps, args.m)
      );
      return { status: 'applied', capture };
    }
    observability = args.hooks.rememberPersisted(args.txc, args.deps, args.m);
  }
  if (args.deps.holdRecord === undefined) await observability;
  return { status: 'applied', capture };
}

function authMatchesHint(auth: ReplayAuth, hint: ReplayAuth): boolean {
  return (
    auth.actorId === hint.actorId &&
    auth.accountId === hint.accountId &&
    auth.deviceId === hint.deviceId &&
    auth.isAnon === hint.isAnon
  );
}

function prefetchReplayTopics(
  txc: Pick<SqlClient, 'query' | 'run'>,
  mutation: NonNullable<MutationRegistry[string]>,
  parsedValue: unknown,
  auth: ReplayAuth
): boolean {
  if (mutation.prefetchTopics === undefined) return false;
  const ctx = topicMapCtxFromEnv(auth);
  const rows = mutation.prefetchTopics(parsedValue, ctx);
  if (rows.length === 0) return false;
  prefetchSaveWaveTopics(txc, rows, ctx);
  return true;
}

async function applyReplayMutationInTxn(args: {
  readonly txc: Pick<SqlClient, 'query' | 'run'>;
  readonly deps: ReplayMutationDeps;
  readonly m: MutationRow;
  readonly mutation: NonNullable<MutationRegistry[string]>;
  readonly parsedValue: unknown;
  readonly hooks: ReplayTxnHooks;
  readonly topicsPrefetched: boolean;
  readonly hintAuth: ReplayAuth | undefined;
}): Promise<ReplayOutcome> {
  const { txc, m, mutation, parsedValue, hooks, hintAuth } = args;
  const settleClaim = startClaimInTxn({ txc, deps: args.deps, m, hintAuth });
  const auth = await hooks.settleAuth(args.deps.auth);
  let topicsPrefetched = args.topicsPrefetched;
  if (hintAuth !== undefined && !authMatchesHint(auth, hintAuth)) {
    forgetReads(txc);
    invalidateSaveWavePrefetch(txc);
    topicsPrefetched = false;
  }
  const deps: SettledReplayDeps = { ...args.deps, auth };
  const serverNowMs = deps.now();
  const env = buildReplayMutationEnv({
    deps,
    mutation,
    serverNowMs,
    clampedClientMs: clientMs(m.createdAt, serverNowMs),
  });
  const topicMap = deps.topicMap;
  const wrapped = wrapMutationDb(
    txc,
    env,
    topicMap === undefined
      ? undefined
      : { skipReturningForRun: (table) => skipRowCapture(topicMap[table]) }
  );
  const tx = wrappedMutationTx(deps, wrapped, auth, m.id);
  if (hintAuth === undefined && args.deps.auth instanceof Promise) {
    const actor = readAheadAuth(auth, deps.preparedValue);
    mutation.readAhead?.(txc, parsedValue, actor, deps.now);
  }
  if (!topicsPrefetched) prefetchReplayTopics(txc, mutation, parsedValue, auth);
  const authorizeP = startAuthorize({ deps, m, parsedValue, tx, env });
  if (!(await settleClaim(auth))) {
    await authorizeP.catch(() => undefined);
    await deps.rewind(auth);
    return readDuplicateVerdict(txc, deps, m, auth);
  }
  await authorizeP;
  return finishAppliedMutation({
    txc,
    deps,
    m,
    mutation,
    parsedValue,
    tx,
    env,
    wrapped,
    hooks,
  });
}

async function applyOrAccept(args: {
  readonly txc: Pick<SqlClient, 'query' | 'run'>;
  readonly deps: SettledReplayDeps;
  readonly m: MutationRow;
  readonly mutation: NonNullable<MutationRegistry[string]>;
  readonly parsedValue: unknown;
  readonly tx: MutationDb;
  readonly env: MutationEnv;
  readonly wrapped: WrappedMutationDb;
}): Promise<WriteCaptureSnapshot> {
  const { mutation, deps, m, parsedValue } = args;
  if (isServerMutation(mutation))
    return acceptServerMutation({
      txc: args.txc,
      deps,
      mutation: m,
      contract: mutation,
      rawArgs: JSON.parse(m.args) as unknown,
      parsedArgs: parsedValue,
    });
  await mutation.run(
    {
      tx: args.tx,
      env: args.env,
      ...(deps.preparedValue === undefined
        ? {}
        : { prepared: deps.preparedValue }),
    },
    parsedValue
  );
  return args.wrapped.getCapture();
}

export async function readDuplicateVerdict(
  txc: Pick<SqlClient, 'query' | 'run'>,
  { registry, now }: Pick<ReplayMutationDeps, 'registry' | 'now'>,
  m: MutationRow,
  auth: { readonly deviceId: string; readonly accountId: string | null }
): Promise<ReplayOutcome> {
  const contract = registry[m.name];
  if (
    contract !== undefined &&
    isServerMutation(contract) &&
    (await conflictsWithAcceptedOperation(
      txc,
      m,
      JSON.parse(m.args) as unknown
    ))
  )
    return {
      status: 'rejected',
      code: 'OPERATION_IDENTITY_CONFLICT',
      message:
        'This request identity was already used for a different request.',
    };
  return storedReplayVerdict(
    txc,
    { id: m.id, clientId: auth.deviceId, accountId: auth.accountId },
    now()
  );
}

function rejectedOutcome(failure: MutationFailure): ReplayOutcome {
  return {
    status: 'rejected',
    code: failure.code,
    message: failure.message,
    ...(failure.meta === undefined ? {} : { meta: failure.meta }),
  };
}

async function rejectInTxn(args: {
  readonly txc: Pick<SqlClient, 'query' | 'run'>;
  readonly deps: SettledReplayDeps;
  readonly m: MutationRow;
  readonly failure: MutationFailure;
  readonly hooks: ReplayTxnHooks;
}): Promise<ReplayOutcome> {
  await recordRejectedInTxn({
    txc: args.txc,
    m: args.m,
    failure: args.failure,
    deps: args.deps,
    claimed: true,
    appendRejected: args.hooks.appendRejected,
  });
  return rejectedOutcome(args.failure);
}

type PreparedMutationReads = {
  readonly topicsPrefetched: boolean;
  readonly hintAuth: ReplayAuth | undefined;
};

function readAheadAuth(
  auth: ReplayAuth | undefined,
  prepared: unknown
): MutationReadAheadAuth | undefined {
  return auth === undefined || prepared === undefined
    ? auth
    : { ...auth, prepared };
}

function prepareMutationReads(
  txc: Pick<SqlClient, 'query' | 'run'>,
  deps: ReplayMutationDeps,
  input: PreparedMutationInput
): PreparedMutationReads {
  forgetReads(txc);
  resetSaveWaveMutation(txc);
  if (!input.ok) return { topicsPrefetched: false, hintAuth: undefined };
  const settled = deps.auth instanceof Promise ? undefined : deps.auth;
  const hintAuth = settled === undefined ? deps.authHint : undefined;
  const prefetchAuth = settled ?? hintAuth;
  input.mutation.readAhead?.(
    txc,
    input.parsedValue,
    readAheadAuth(prefetchAuth, deps.preparedValue),
    deps.now
  );
  const topicsPrefetched =
    prefetchAuth !== undefined &&
    prefetchReplayTopics(txc, input.mutation, input.parsedValue, prefetchAuth);
  return { topicsPrefetched, hintAuth };
}

async function replayPreparedInTxn(args: {
  readonly txc: Pick<SqlClient, 'query' | 'run'>;
  readonly deps: ReplayMutationDeps;
  readonly m: MutationRow;
  readonly hooks: ReplayTxnHooks;
  readonly input: PreparedMutationInput;
  readonly prepared: PreparedMutationReads;
}): Promise<ReplayOutcome> {
  const { txc, deps, m, hooks, input, prepared } = args;
  if (input.ok) {
    return applyReplayMutationInTxn({
      txc,
      deps,
      m,
      mutation: input.mutation,
      parsedValue: input.parsedValue,
      hooks,
      topicsPrefetched: prepared.topicsPrefetched,
      hintAuth: prepared.hintAuth,
    });
  }
  const settleClaim = startClaimInTxn({
    txc,
    deps,
    m,
    hintAuth: prepared.hintAuth,
  });
  const auth = await hooks.settleAuth(deps.auth);
  const resolved: SettledReplayDeps = { ...deps, auth };
  if (!(await settleClaim(auth))) {
    return readDuplicateVerdict(txc, resolved, m, auth);
  }
  return rejectInTxn({
    txc,
    deps: resolved,
    m,
    failure: input.failure,
    hooks,
  });
}

async function rejectThrownError(
  deps: ReplayMutationDeps,
  m: MutationRow,
  e: unknown,
  hooks: ReplayTxnHooks
): Promise<ReplayOutcome> {
  if (e instanceof SingleMutationRollback) {
    throw e;
  }
  const mutation = deps.registry[m.name];
  const mapped = mapConstraintError(e, mutation?.constraintErrors);
  if (mapped !== undefined) {
    if (deps.rejectOutsideTransaction === true) {
      throw new SingleMutationRollback(m, await hooks.settleAuth(deps.auth), {
        kind: 'rejected',
        failure: mapped,
      });
    }
    await hooks.recordMutationRejection(deps, m, mapped);
    return rejectedOutcome(mapped);
  }
  if (isMutationError(e)) {
    const failure = mutationErrorToFailure(e, m.name);
    if (deps.rejectOutsideTransaction === true) {
      throw new SingleMutationRollback(m, await hooks.settleAuth(deps.auth), {
        kind: 'rejected',
        failure,
      });
    }
    await hooks.recordMutationRejection(deps, m, failure);
    return rejectedOutcome(failure);
  }
  throw e;
}

export async function replayMutationCore(
  deps: ReplayMutationDeps,
  m: MutationRow,
  hooks: ReplayTxnHooks
): Promise<ReplayOutcome> {
  try {
    const input =
      deps.preparsedInput ?? (await preparseMutationInput(deps.registry, m));
    if (deps.runInSavepoint !== undefined) {
      let prepared: PreparedMutationReads = {
        topicsPrefetched: false,
        hintAuth: undefined,
      };
      return await deps.runInSavepoint(
        (txc) => {
          prepared = prepareMutationReads(txc, deps, input);
        },
        (txc) => replayPreparedInTxn({ txc, deps, m, hooks, input, prepared })
      );
    }
    return await deps.serverDb.transaction((txc) => {
      const prepared = prepareMutationReads(txc, deps, input);
      return replayPreparedInTxn({ txc, deps, m, hooks, input, prepared });
    });
  } catch (e) {
    return rejectThrownError(deps, m, e, hooks);
  }
}
