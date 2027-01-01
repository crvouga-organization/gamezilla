import { assert } from '@platform/assert-shared/singleton';
import { serializeTraceContext } from '@platform/observability-shared/correlation';
import { observeSync, withSpan } from '@platform/observability-shared/span';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  isMutationError,
  mutationErrorToFailure,
} from '@platform/sync-engine-shared/failures';
import {
  mutationCorrelationIdentity,
  mutationOriginTraceparent,
} from '@platform/sync-engine-shared/interaction-correlation';
import type {
  MutateResult,
  Mutation,
  MutationEnv,
  MutationError,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import {
  parseStandardSchema,
  schemaIssuesToFailures,
} from '@platform/sync-engine-shared/standard-schema';
import { isStorageFullError } from '@platform/sync-engine-shared/storage-full-error';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import type { MutationVerdict } from '@platform/sync-engine-snapshots-client/mutation-status';
import { reobserveParsedPendingChoice } from '@platform/sync-engine-snapshots-client/reobserve-pending-choice';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type {
  QueuedMutationOutcome,
  QueueMutationArgs,
} from './apply-queued-mutation';
import {
  AST_MUTATION_SQL,
  LOCAL_WRITE_CAPTURE,
  loadMutationModules,
  QUEUED_MUTATION,
} from './framework-options';
import { bindTxToDb, trackForegroundWrite } from './merge-upsert';
import { OFFLINE_REFUSAL } from './online-only-refusal';
import { NO_DATABASE_WAIT, personDatabaseWait } from './sync-phases';

export { AST_MUTATION_SQL, LOCAL_WRITE_CAPTURE };

export async function prefetchMutationCapture(): Promise<void> {
  await Promise.all(loadMutationModules());
}

export type MutationClientIds = {
  readonly clientId: string;
};

export type MutationConnectivity = {
  readonly isOnline: () => boolean;
};

export type MutationClient = {
  readonly query: SqlClient['query'];
  readonly mutate: <A>(
    m: Mutation<A>,
    args: A,
    retryWhile?: AbortSignal
  ) => Promise<MutateResult>;
  readonly drain: () => Promise<void>;
};

export type CreateMutationClientOptions = {
  readonly db: SqlClient;
  readonly registry?: MutationRegistry | undefined;
  readonly env: MutationEnv;
  readonly ids: MutationClientIds;
  readonly connectivity: MutationConnectivity;
  readonly onQueued?: (info: {
    readonly mutation: Mutation<unknown>;
    readonly args: unknown;
    readonly capture: WriteCaptureSnapshot;
  }) => void;
  readonly createId: CreateId;
  readonly awaitVerdict?: (
    mutationId: string,
    retryWhile?: AbortSignal
  ) => Promise<MutationVerdict>;
};

async function withServerVerdict<A>(
  m: Mutation<A>,
  local: MutateResult,
  awaitVerdict: CreateMutationClientOptions['awaitVerdict'],
  retryWhile?: AbortSignal
): Promise<MutateResult> {
  if (!local.ok || m.pendingUx !== 'pending' || awaitVerdict === undefined) {
    return local;
  }
  const verdict = await awaitVerdict(
    local.mutationId,
    m.requiresOnline ? retryWhile : undefined
  );
  if (verdict.status !== 'rejected') return local;
  return {
    ok: false,
    failures: [
      {
        rule: m.name,
        code: verdict.code,
        message: verdict.message,
        ...(verdict.meta === undefined ? {} : { meta: verdict.meta }),
      },
    ],
  };
}

function isMutationQueueUniqueError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /unique constraint failed:\s*sync_engine_mutations(?:\.id)?/i.test(
    message
  );
}

function assertNoInternalTableError(
  error: unknown,
  mutation: string,
  clientId: string
): void {
  const message = error instanceof Error ? error.message : String(error);
  if (
    !/sync_engine_[a-z0-9_]+|unique constraint failed: sync_engine/i.test(
      message
    )
  )
    return;
  assert.fail('sync-engine internal table operation failed', {
    table: 'sync_engine_mutations',
    mutation,
    clientId,
    error: message,
  });
}

type MutationWriter = typeof import('./apply-queued-mutation');

async function recordLocalMutationRefusal<A>(
  writer: MutationWriter,
  args: QueueMutationArgs<A>,
  error: MutationError
): Promise<void> {
  await args.db.transaction(async (tx) => {
    const createdAt = args.env.now().toISOString();
    const id = await writer.nextUniqueMutationId(
      tx,
      args.createId,
      args.env.now().getTime()
    );
    await writer.storeLocalRefusal(
      tx,
      {
        id,
        name: args.mutation.name,
        args: args.value,
        clientId: args.clientId,
        originTraceparent: args.originTraceparent,
        originSessionId: args.originSessionId,
        originBuildSha: args.originBuildSha,
        createdAt,
        deletedAt: createdAt,
        optimisticWrites: false,
      },
      error
    );
  });
}

type QueueAttemptArgs<A> = QueueMutationArgs<A> &
  Pick<MutateCall<A>, 'onDatabase'>;

async function runQueueAttempt<A>(
  writer: MutationWriter,
  args: QueueAttemptArgs<A>,
  attempt: number
): Promise<QueuedMutationOutcome> {
  const mode =
    args.mutation.startedByApp === true ? undefined : 'foreground-local-write';
  return args.db.transaction(async (txc) => {
    args.onDatabase();
    bindTxToDb(txc, args.db);
    const pendingChoice =
      args.mutation.pendingUx === 'pending'
        ? reobserveParsedPendingChoice({
            db: txc,
            clientId: args.clientId,
            mutationName: args.mutation.name,
            parsedValue: args.value,
          })
        : undefined;
    void pendingChoice?.catch(() => undefined);
    return writer.writeQueuedMutation({
      tx: txc,
      args,
      attempt,
      loadAst: () => AST_MUTATION_SQL.load(),
      ...(pendingChoice === undefined ? {} : { pendingChoice }),
    });
  }, mode);
}

async function queueMutation<A>(
  args: QueueAttemptArgs<A>
): Promise<QueuedMutationOutcome> {
  const [writer] = await Promise.all([
    QUEUED_MUTATION.load(),
    LOCAL_WRITE_CAPTURE.load(),
  ]);
  let outcome: QueuedMutationOutcome | undefined;
  for (let attempt = 0; attempt < 8 && outcome === undefined; attempt += 1) {
    try {
      outcome = await runQueueAttempt(writer, args, attempt);
    } catch (e) {
      if (args.mutation.pendingUx === 'local' && isMutationError(e)) {
        await recordLocalMutationRefusal(writer, args, e);
        throw e;
      }
      if (!isMutationQueueUniqueError(e) || attempt === 7) throw e;
    }
  }
  assert.defined(outcome, 'sync_engine_mutations row must be queued');
  return outcome;
}

function mutateCaughtResult(
  error: unknown,
  mutationName: string
): MutateResult | null {
  if (isMutationError(error)) {
    return {
      ok: false,
      failures: [mutationErrorToFailure(error, mutationName)],
    };
  }
  if (isStorageFullError(error)) {
    return {
      ok: false,
      failures: [
        {
          rule: mutationName,
          code: 'STORAGE_FULL',
          message: 'Device storage is full.',
        },
      ],
    };
  }
  return null;
}

function snapshotMutationEnv(env: MutationEnv): MutationEnv {
  const snapshot: MutationEnv = {
    actorId: env.actorId,
    deviceId: env.deviceId,
    accountId: env.accountId,
    isAnon: env.isAnon,
    now: env.now,
    createId: env.createId,
    ...(env.turnGames === undefined ? {} : { turnGames: env.turnGames }),
    ...(env.contentRules === undefined
      ? {}
      : { contentRules: env.contentRules }),
  };
  if (env.serverNow === undefined) {
    return snapshot;
  }
  return { ...snapshot, serverNow: env.serverNow };
}

type MutationOrigin = {
  readonly originTraceparent: string | null;
  readonly originSessionId: string | null;
  readonly originBuildSha: string | null;
};

type MutateCall<A> = {
  readonly mutation: Mutation<A>;
  readonly args: A;
  readonly origin: MutationOrigin;
  readonly env: MutationEnv;
  readonly online: boolean;
  readonly onDatabase: () => void;
};

function captureMutationOrigin(): MutationOrigin {
  const correlationIdentity = mutationCorrelationIdentity();
  return {
    originTraceparent:
      mutationOriginTraceparent() ?? serializeTraceContext() ?? null,
    originSessionId: correlationIdentity?.sessionId ?? null,
    originBuildSha: correlationIdentity?.buildSha ?? null,
  };
}

function captureMutateCall<A>(
  env: MutationEnv,
  connectivity: MutationConnectivity,
  mutation: Mutation<A>,
  args: A
): Omit<MutateCall<A>, 'onDatabase'> {
  return {
    mutation,
    args,
    origin: captureMutationOrigin(),
    env: snapshotMutationEnv(env),
    online: connectivity.isOnline(),
  };
}

async function queueParsedMutation<A>(
  options: CreateMutationClientOptions,
  call: MutateCall<A>,
  value: A
): Promise<MutateResult> {
  const { mutation, origin } = call;
  try {
    const queued = await queueMutation({
      db: options.db,
      mutation,
      value,
      env: call.env,
      clientId: options.ids.clientId,
      createId: options.createId,
      onDatabase: call.onDatabase,
      ...origin,
    });
    if (!queued.reobserved) {
      options.onQueued?.({
        mutation,
        args: value,
        capture: queued.capture,
      });
    }
    return { ok: true, mutationId: queued.mutationId };
  } catch (e) {
    assertNoInternalTableError(e, mutation.name, options.ids.clientId);
    const caught = mutateCaughtResult(e, mutation.name);
    if (caught !== null) return caught;
    throw e;
  }
}

async function applyMutation<A>(
  options: CreateMutationClientOptions,
  call: MutateCall<A>,
  onValidatedWrite: () => void
): Promise<MutateResult> {
  const parsed = await parseStandardSchema(call.mutation.args, call.args);
  if (call.mutation.requiresOnline === true && !call.online) {
    if (parsed.ok && call.mutation.pendingUx === 'pending') {
      const pendingId = await reobserveParsedPendingChoice({
        db: options.db,
        clientId: options.ids.clientId,
        mutationName: call.mutation.name,
        parsedValue: parsed.value,
      });
      if (pendingId !== null) return { ok: true, mutationId: pendingId };
    }
    return {
      ok: false,
      failures: [{ rule: call.mutation.name, ...OFFLINE_REFUSAL }],
    };
  }
  if (!parsed.ok) {
    return {
      ok: false,
      failures: schemaIssuesToFailures(parsed.issues, call.mutation.name),
    };
  }
  onValidatedWrite();
  return queueParsedMutation(options, call, parsed.value);
}

function isNotStorageFull(result: MutateResult): boolean {
  return (
    result.ok ||
    !result.failures.some((failure) => failure.code === 'STORAGE_FULL')
  );
}

function createMutationTurnQueue() {
  let foregroundTail: Promise<unknown> = Promise.resolve();
  let automaticTail: Promise<unknown> = Promise.resolve();
  let foregroundPending = 0;
  let automaticActive = 0;
  let foregroundIdle: PromiseWithResolvers<void> | null = null;

  const waitForForegroundIdle = (): Promise<void> => {
    if (foregroundPending === 0) return Promise.resolve();
    foregroundIdle ??= Promise.withResolvers<void>();
    return foregroundIdle.promise;
  };

  const finishForeground = (): void => {
    foregroundPending -= 1;
    if (foregroundPending === 0 && foregroundIdle !== null) {
      const idle = foregroundIdle;
      foregroundIdle = null;
      idle.resolve();
    }
  };

  const finishAutomatic = (): void => {
    automaticActive -= 1;
  };

  return {
    enqueue<T>(
      priority: 'foreground' | 'automatic',
      work: () => Promise<T>
    ): Promise<T> {
      if (priority === 'foreground') {
        foregroundPending += 1;
        const run = foregroundTail.then(work, work);
        foregroundTail = run.then(finishForeground, finishForeground);
        return run;
      }
      const startImmediately = automaticActive === 0 && foregroundPending === 0;
      automaticActive += 1;
      const startAutomatic = startImmediately
        ? work
        : (): Promise<T> => waitForForegroundIdle().then(work);
      const run = automaticTail.then(startAutomatic, startAutomatic);
      automaticTail = run.then(finishAutomatic, finishAutomatic);
      return run;
    },
    drain(): Promise<void> {
      return Promise.all([foregroundTail, automaticTail]).then(() => undefined);
    },
  };
}

export function createMutationClient(
  options: CreateMutationClientOptions
): MutationClient {
  const { db, env, connectivity } = options;
  const queue = createMutationTurnQueue();
  return {
    query: (query) => db.query(query),
    drain: () => queue.drain(),

    async mutate<A>(
      m: Mutation<A>,
      args: A,
      retryWhile?: AbortSignal
    ): Promise<MutateResult> {
      const wait =
        m.startedByApp === true ? NO_DATABASE_WAIT : personDatabaseWait();
      const call = {
        ...captureMutateCall(env, connectivity, m, args),
        onDatabase: wait.started,
      };
      const priority = m.startedByApp === true ? 'automatic' : 'foreground';
      const onValidatedWrite = () => {
        if (priority === 'foreground') trackForegroundWrite(db, localResult);
      };
      const apply = () =>
        queue.enqueue(priority, () =>
          applyMutation(options, call, onValidatedWrite).finally(wait.settled)
        );
      const localResult: Promise<MutateResult> =
        m.startedByApp === true
          ? withSpan('sync.work.automatic', apply)
          : observeSync('local-write', apply, undefined, isNotStorageFull);
      return withServerVerdict(
        m,
        await localResult,
        options.awaitVerdict,
        retryWhile
      );
    },
  };
}
