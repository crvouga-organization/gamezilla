import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { settleAll } from '@platform/async-shared/settle-all';
import { bindIdentity } from '@platform/observability-shared/identity-scope';
import type { PubSub } from '@platform/pubsub-shared/interface';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import {
  type SqlClient,
  schedulePipelinedCommit,
} from '@platform/sql-client-shared/interface';
import {
  getRequestReadScope,
  withScopedRequestCache,
} from '@platform/sql-client-shared/statement-cache';
import type { MutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import type {
  ContentRules,
  MutationAuthorize,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import type { AuthErrorBody } from '@platform/sync-engine-shared/v2';
import {
  MAX_MUTATIONS_BATCH,
  MAX_MUTATIONS_BODY_BYTES,
  SYNC_PROTOCOL_VERSION,
  versionedContract,
  WITHDRAWAL_PATH,
} from '@platform/sync-engine-shared/v2';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { Context, Hono } from 'hono';
import { countMutationReplays } from './count-mutation-replays';
import type { MutationLifecycle } from './mutation-lifecycle';
import { announceAgain, publishPushMessages } from './notify-channels';
import {
  isWithdrawal,
  type MutationsBatchBody,
  parseMutationsBatchBody,
} from './parse-batch-body';
import { prepareSingleBatchValue } from './prepare-mutation';
import { prepareMutationPush, settledPushSeqs } from './prepare-mutation-push';
import {
  processMutationsBatch,
  repeatedAmong,
  singleResult,
} from './process-mutations-batch';
import {
  type MutationRow,
  type PreparedMutationInput,
  preparseMutationInput,
  type ReplayOutcome,
  readDuplicateVerdict,
  recordMutationRejection,
  SingleMutationRollback,
} from './replay-mutation';
import type { SyncSqlVariables } from './resolve-request-sql';
import { resolveRequestSql } from './resolve-request-sql';
import { openSaveWave, retryMutationTransaction } from './save-wave';
import type { SyncAppAuth } from './sync-app-auth';
import { isAuthErrorBody } from './sync-app-auth';
import { assertSyncProtocol, syncBodyCap } from './sync-protocol-gate';

class SaveAuthRejected extends Error {
  readonly body: AuthErrorBody;

  constructor(body: AuthErrorBody) {
    assert.record(body, 'SaveAuthRejected: auth error body must be a record');
    super('auth');
    this.name = 'SaveAuthRejected';
    this.body = body;
  }
}

type PrepareNotifyArgs = {
  readonly deps: MountMutationsRouteDeps;
  readonly auth: SyncAppAuth | Promise<SyncAppAuth>;
  readonly authHint: SyncAppAuth | undefined;
  readonly mutationRows: readonly MutationRow[];
  readonly preparsedInputs: ReadonlyMap<MutationRow, PreparedMutationInput>;
  readonly preparedValues?: ReadonlyMap<MutationRow, unknown>;
  readonly tx: SqlClient;
  readonly singleMutationOuterTx: boolean;
};

function batchReplayOptions(args: PrepareNotifyArgs) {
  const {
    deps,
    auth,
    authHint,
    mutationRows,
    preparsedInputs,
    preparedValues,
    tx,
  } = args;
  return {
    transaction: tx,
    registry: deps.mutations,
    auth,
    ...(authHint === undefined ? {} : { authHint }),
    mutations: mutationRows,
    preparsedInputs,
    ...(preparedValues === undefined ? {} : { preparedValues }),
    singleMutationOuterTx: args.singleMutationOuterTx,
    now: deps.now,
    createId: deps.createId,
    ...(deps.authorize !== undefined ? { authorize: deps.authorize } : {}),
    ...(deps.wrapMutationTx === undefined
      ? {}
      : { wrapMutationTx: deps.wrapMutationTx }),
    ...(deps.turnGames === undefined ? {} : { turnGames: deps.turnGames }),
    ...(deps.rooms === undefined ? {} : { rooms: deps.rooms }),
    ...(deps.contentRulesAt !== undefined
      ? { contentRulesAt: deps.contentRulesAt }
      : {}),
    ...(deps.executors === undefined ? {} : { executors: deps.executors }),
    ...(deps.topicMap === undefined ? {} : { topicMap: deps.topicMap }),
  };
}

async function prepareMutationNotifyIn(args: PrepareNotifyArgs) {
  const { deps, auth, tx } = args;
  openSaveWave(tx, {
    topicMap: deps.topicMap,
    now: deps.now,
    onFinalQuerySent: () => schedulePipelinedCommit(tx),
  });
  const result = await processMutationsBatch(
    batchReplayOptions(args),
    async ({ applied }, flushDeferred) => {
      const settled = await auth;
      if (deps.pubsub === undefined || applied.length === 0) {
        flushDeferred();
        schedulePipelinedCommit(tx);
        return undefined;
      }
      return prepareMutationPush({
        db: tx,
        auth: settled,
        captures: applied.map((item) => item.capture),
        topicMap: deps.topicMap,
        rowImageFanout: deps.rowImageFanout === true,
        now: deps.now,
        onBeforeFinalWrite: flushDeferred,
        onFinalQuerySent: () => schedulePipelinedCommit(tx),
      });
    }
  );
  return { result, push: result.alongside };
}

export type MountMutationsRouteDeps = MutationLifecycle & {
  readonly resolveAuth: (
    request: Request,
    sql?: SqlClient,
    mutationNames?: readonly string[],
    options?: { readonly readOnly?: boolean }
  ) => Promise<SyncAppAuth | AuthErrorBody>;
  readonly resolveAuthHint?: (request: Request) => SyncAppAuth | undefined;
  readonly wrapMutationBatchDb?: (db: SqlClient) => SqlClient;
  readonly wrapQueryBatchDb?: (
    db: SqlClient,
    options?: { readonly lanes?: number }
  ) => SqlClient;
  readonly getSql: () => SqlClient;
  readonly mutations: MutationRegistry;
  readonly now: () => number;
  readonly createId: CreateId;
  readonly nextCheckpoint: () => string;
  readonly pubsub?: PubSub;
  readonly rowImageFanout?: boolean;
  readonly topicMap?: TopicMap;
  readonly authorize?: MutationAuthorize;
  readonly turnGames?: TurnGames;
  readonly rooms?: RoomServicePort;
  readonly contentRulesAt?: (atMs: number) => ContentRules;
  readonly executors?: MutationExecutorRegistry;
  readonly onOperationsAccepted?: () => Promise<void> | void;
  readonly onCommitted?: (
    captures: readonly WriteCaptureSnapshot[]
  ) => Promise<void>;
};

type MutationNotification = Awaited<ReturnType<typeof prepareMutationNotifyIn>>;

type Committed = {
  readonly db: SqlClient;
  readonly auth: SyncAppAuth;
  readonly saves: readonly MutationRow[];
  readonly notified: MutationNotification;
};

async function notifyAfterCommit(
  deps: MountMutationsRouteDeps,
  committed: Committed
): Promise<void> {
  const { db, auth, saves, notified } = committed;
  const { result, push } = notified;
  const publishWork = (async () => {
    if (deps.pubsub !== undefined && push !== undefined) {
      await publishPushMessages({
        ...push,
        pushSeqs: await settledPushSeqs(db, push, deps.now),
        pubsub: deps.pubsub,
        checkpoint: deps.nextCheckpoint(),
        label: result.applied.map((applied) => applied.name).join(','),
      });
    }
  })();
  const postCommitWork = (async () => {
    if (result.accepted > 0) await deps.onOperationsAccepted?.();
    const captures = result.applied.map((item) => item.capture);
    if (captures.length > 0) await deps.onCommitted?.(captures);
    const appliedIds = result.verdicts
      .filter((verdict) => verdict.status === 'applied')
      .map((verdict) => verdict.mutationId);
    await deps.onCommittedMutations?.({
      db,
      auth,
      mutationIds: appliedIds,
      ...(appliedIds.length === captures.length ? { captures } : {}),
    });
  })();
  await settleAll([
    publishWork,
    postCommitWork,
    announceAgain(deps, {
      db,
      auth,
      saves: repeatedAmong(saves, result),
    }),
  ]);
}

type MutationsContext = Context<{ Variables: SyncSqlVariables }>;

function isSavableBatch(
  parsed: MutationsBatchBody | null
): parsed is MutationsBatchBody {
  return parsed !== null && parsed.mutations.length <= MAX_MUTATIONS_BATCH;
}

async function authFailureResponse(
  c: MutationsContext,
  deps: MountMutationsRouteDeps,
  parsed: MutationsBatchBody | null
): Promise<Response> {
  const auth = await deps.resolveAuth(c.req.raw);
  if (isAuthErrorBody(auth)) return c.json(auth, 401);
  if (parsed === null) return c.json({ error: 'invalid_batch' }, 400);
  return c.json({ error: 'batch_too_large' }, 413);
}

function unreplayedBatch(): MutationNotification {
  return {
    result: {
      ok: true,
      verdicts: [],
      applied: [],
      ackSeq: 0,
      accepted: 0,
      repeated: false,
    },
    push: undefined,
  };
}

function singleOutcomeNotification(
  registry: MutationRegistry,
  mutation: MutationRow,
  outcome: ReplayOutcome
): MutationNotification {
  return { result: singleResult(registry, mutation, outcome), push: undefined };
}

async function handleSingleMutationRollback(
  db: SqlClient,
  deps: MountMutationsRouteDeps,
  error: SingleMutationRollback,
  rememberAuth: (auth: SyncAppAuth) => void
): Promise<MutationNotification> {
  rememberAuth(error.auth);
  if (error.outcome.kind === 'rejected') {
    const { failure } = error.outcome;
    await recordMutationRejection(
      {
        serverDb: db,
        now: deps.now,
        createId: deps.createId,
        auth: error.auth,
      },
      error.mutation,
      failure
    );
    return singleOutcomeNotification(deps.mutations, error.mutation, {
      status: 'rejected',
      code: failure.code,
      message: failure.message,
      ...(failure.meta === undefined ? {} : { meta: failure.meta }),
    });
  }
  const outcome = await readDuplicateVerdict(
    db,
    { registry: deps.mutations, now: deps.now },
    error.mutation,
    error.auth
  );
  return singleOutcomeNotification(deps.mutations, error.mutation, outcome);
}

async function preparseBatchRows(
  registry: MutationRegistry,
  rows: readonly MutationRow[]
): Promise<ReadonlyMap<MutationRow, PreparedMutationInput>> {
  const entries = await Promise.all(
    rows.map(
      async (row) => [row, await preparseMutationInput(registry, row)] as const
    )
  );
  return new Map<MutationRow, PreparedMutationInput>(entries);
}

async function replayAttemptInTx(input: {
  readonly c: MutationsContext;
  readonly deps: MountMutationsRouteDeps;
  readonly db: SqlClient;
  readonly tx: SqlClient;
  readonly attempt: number;
  readonly parsed: MutationsBatchBody;
  readonly preparsedInputs: ReadonlyMap<MutationRow, PreparedMutationInput>;
  readonly preparedValues: ReadonlyMap<MutationRow, unknown> | undefined;
  readonly singleMutationOuterTx: boolean;
  readonly rememberAuth: (auth: SyncAppAuth) => void;
}): Promise<MutationNotification> {
  const { c, deps, db, tx, attempt, parsed, preparsedInputs, preparedValues } =
    input;
  const scoped = withScopedRequestCache(
    tx,
    attempt === 1 ? getRequestReadScope(db) : undefined
  );
  const batched = deps.wrapMutationBatchDb?.(scoped) ?? scoped;
  const authHint =
    attempt === 1 ? deps.resolveAuthHint?.(c.req.raw) : undefined;
  const mutationNames = parsed.mutations.map((row) => row.name);
  const authP = deps
    .resolveAuth(c.req.raw, batched, mutationNames)
    .then((auth) => {
      if (isAuthErrorBody(auth)) throw new SaveAuthRejected(auth);
      return auth;
    });
  void authP.catch(() => undefined);
  const notified = await prepareMutationNotifyIn({
    deps,
    auth: authP,
    authHint,
    mutationRows: parsed.mutations,
    preparsedInputs,
    ...(preparedValues === undefined ? {} : { preparedValues }),
    tx: batched,
    singleMutationOuterTx: input.singleMutationOuterTx,
  });
  input.rememberAuth(await authP);
  return notified;
}

async function replayMutationsOnce(input: {
  readonly c: MutationsContext;
  readonly deps: MountMutationsRouteDeps;
  readonly db: SqlClient;
  readonly parsed: MutationsBatchBody;
  readonly rememberAuth: (auth: SyncAppAuth) => void;
}): Promise<MutationNotification> {
  const { c, deps, db, parsed, rememberAuth } = input;
  const preparsedInputs = await preparseBatchRows(
    deps.mutations,
    parsed.mutations
  );
  const singleMutationOuterTx = parsed.mutations.length === 1;
  const prepared = await prepareSingleBatchValue({
    request: c.req.raw,
    db,
    deps,
    rows: parsed.mutations,
    preparsedInputs,
  });
  if (prepared.kind === 'auth-error') throw new SaveAuthRejected(prepared.body);
  let attempt = 0;
  try {
    return await retryMutationTransaction(db, (tx) => {
      attempt += 1;
      return replayAttemptInTx({
        c,
        deps,
        db,
        tx,
        attempt,
        parsed,
        preparsedInputs,
        preparedValues: prepared.values,
        singleMutationOuterTx,
        rememberAuth,
      });
    });
  } catch (error: unknown) {
    if (error instanceof SingleMutationRollback) {
      return handleSingleMutationRollback(db, deps, error, rememberAuth);
    }
    throw error;
  }
}

async function runMutationBatch(
  c: MutationsContext,
  deps: MountMutationsRouteDeps,
  db: SqlClient,
  parsed: MutationsBatchBody
): Promise<
  | {
      readonly ok: true;
      readonly auth: SyncAppAuth;
      readonly notified: MutationNotification;
    }
  | { readonly ok: false; readonly response: Response }
> {
  let auth: SyncAppAuth | undefined;
  let rejected: AuthErrorBody | undefined;
  const notified = await countMutationReplays(parsed.mutations.length, () =>
    replayMutationsOnce({
      c,
      deps,
      db,
      parsed,
      rememberAuth: (settled) => {
        auth = settled;
      },
    }).catch((error: unknown) => {
      if (!(error instanceof SaveAuthRejected)) throw error;
      rejected = error.body;
      return unreplayedBatch();
    })
  );
  if (rejected !== undefined) {
    return { ok: false, response: c.json(rejected, 401) };
  }
  return { ok: true, auth: present(auth, 'settled save auth'), notified };
}

function acceptedMutationResponse(
  c: MutationsContext,
  deps: MountMutationsRouteDeps,
  notified: MutationNotification
): Response {
  const { result, push } = notified;
  return c.json(
    {
      ok: result.ok,
      serverTimeMs: deps.now(),
      verdicts: result.verdicts,
      ackSeq: result.ackSeq,
      ...(push === undefined
        ? {}
        : { topicPushSeqs: Object.fromEntries(push.pushSeqs) }),
      ...(result.repeated ? { repeated: true } : {}),
      protocol: SYNC_PROTOCOL_VERSION,
    },
    200
  );
}

async function postMutations(
  c: MutationsContext,
  deps: MountMutationsRouteDeps,
  withdrawal = false
): Promise<Response> {
  const db = resolveRequestSql(c, deps.getSql);
  const protocolErr = assertSyncProtocol(c.req.raw);
  if (protocolErr !== null) return c.json(protocolErr, 401);
  const parsed = parseMutationsBatchBody(await c.req.json().catch(() => null));
  if (!isSavableBatch(parsed)) return authFailureResponse(c, deps, parsed);
  if (withdrawal && !isWithdrawal(parsed, deps.mutations))
    return c.json({ error: 'invalid_withdrawal' }, 400);
  if (
    parsed?.mutations.some(
      ({ name }) =>
        versionedContract(name) && !Object.hasOwn(deps.mutations, name)
    )
  ) {
    const auth = await deps.resolveAuth(c.req.raw);
    if (isAuthErrorBody(auth)) return c.json(auth, 401);
    return c.json({ error: 'contract_unavailable' }, 503);
  }
  const saved = await runMutationBatch(c, deps, db, parsed);
  if (!saved.ok) return saved.response;
  bindIdentity({
    userId: saved.auth.accountId ?? saved.auth.actorId,
    deviceId: saved.auth.deviceId,
  });
  const settle = deps.settleCommitted ?? ((followOn) => followOn());
  await settle(() =>
    notifyAfterCommit(deps, {
      db: withScopedRequestCache(db),
      auth: saved.auth,
      saves: parsed.mutations,
      notified: saved.notified,
    })
  );
  return acceptedMutationResponse(c, deps, saved.notified);
}

export function mountMutationsRoute(
  app: Hono<{ Variables: SyncSqlVariables }>,
  deps: MountMutationsRouteDeps
): void {
  app.post('/mutations', syncBodyCap(MAX_MUTATIONS_BODY_BYTES), (c) =>
    postMutations(c, deps)
  );
  app.post(
    WITHDRAWAL_PATH,
    syncBodyCap(MAX_MUTATIONS_BODY_BYTES / MAX_MUTATIONS_BATCH),
    (c) => postMutations(c, deps, true)
  );
}
