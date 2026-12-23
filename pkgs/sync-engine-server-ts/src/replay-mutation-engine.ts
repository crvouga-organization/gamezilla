import { present } from '@pkgs/assert-root-shared-ts/present';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { forgetReads } from '@pkgs/sync-engine-shared-ts/define-mutation';
import {
  isMutationError,
  mutationErrorToFailure,
} from '@pkgs/sync-engine-shared-ts/failures';
import {
  managedInsertColumns,
  managedUpdatedAtIso,
} from '@pkgs/sync-engine-shared-ts/managed-columns';
import type {
  MutationDb,
  MutationEnv,
  MutationFailure,
  MutationRegistry,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import { isServerMutation } from '@pkgs/sync-engine-shared-ts/mutations-types';
import {
  parseStandardSchema,
  schemaIssuesToFailures,
} from '@pkgs/sync-engine-shared-ts/standard-schema';
import { mutationAppliedId } from '@pkgs/sync-engine-shared-ts/tables';
import { topicMapCtxFromEnv } from '@pkgs/sync-engine-shared-ts/topic-map';
import type { WrappedMutationDb } from '@pkgs/sync-engine-shared-ts/wrap-mutation-db';
import { wrapMutationDb } from '@pkgs/sync-engine-shared-ts/wrap-mutation-db';
import type { WriteCaptureSnapshot } from '@pkgs/sync-engine-shared-ts/write-capture';
import {
  acceptServerMutation,
  conflictsWithAcceptedOperation,
} from './accept-server-mutation';
import { mapConstraintError } from './map-constraint-error';
import type {
  MutationRow,
  ReplayAuth,
  ReplayMutationDeps,
  ReplayOutcome,
} from './replay-mutation';
import { buildReplayMutationEnv } from './replay-mutation-env';
import {
  armSaveWave,
  invalidateSaveWavePrefetch,
  prefetchSaveWaveTopics,
  resetSaveWaveMutation,
} from './save-wave';
import { storedReplayVerdict } from './stored-replay-verdict';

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

async function claimAppliedInTxn(args: {
  readonly txc: Pick<SqlClient, 'query' | 'run'>;
  readonly deps: Pick<ReplayMutationDeps, 'now' | 'createId' | 'auth'>;
  readonly m: MutationRow;
  readonly status?: 'applied' | 'rejected';
}): Promise<boolean> {
  const applied = managedInsertColumns(
    args.deps.createId,
    args.deps.now,
    mutationAppliedId(args.m.id)
  );
  const status = args.status ?? 'applied';
  const claimed = await args.txc.query(sql<{ id: string }>`
    INSERT INTO sync_engine_mutations_applied (
      id, mutation_id, client_id, queue_id, seq, status,
      created_at, updated_at, deleted_at
    )
    VALUES (
      ${applied.id}, ${args.m.id}, ${args.m.clientId},
      ${args.m.queueId ?? null}, ${args.m.seq},
      ${status}, ${applied.created_at}, ${applied.updated_at}, ${null}
    )
    ON CONFLICT (id) DO NOTHING
    RETURNING id
  `);
  return claimed.length > 0;
}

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
        ${args.m.clientId},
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
  readonly topicsPrefetched: boolean;
}): Promise<ReplayOutcome> {
  if (!args.topicsPrefetched && args.mutation.prefetchTopics !== undefined) {
    const ctx = topicMapCtxFromEnv(args.env);
    const rows = args.mutation.prefetchTopics(args.parsedValue, ctx);
    if (rows.length > 0) prefetchSaveWaveTopics(args.txc, rows, ctx);
  }
  let observability: Promise<void> | undefined;
  if (args.deps.sealWrites === true && args.mutation.sealsAtWrite === true) {
    armSaveWave(args.txc, topicMapCtxFromEnv(args.env), () => {
      observability = args.hooks.rememberPersisted(args.txc, args.deps, args.m);
      void observability.catch(() => undefined);
    });
  }
  const capture = await applyOrAccept(args);
  if (observability === undefined) {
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
  const claimP = claimAppliedInTxn({ txc, deps: args.deps, m });
  void claimP.catch(() => undefined);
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
  const wrapped = wrapMutationDb(txc, env);
  const tx = wrappedMutationTx(deps, wrapped, auth, m.id);
  const authorizeP = startAuthorize({ deps, m, parsedValue, tx, env });
  if (!(await claimP)) {
    await authorizeP.catch(() => undefined);
    await deps.rewind();
    return duplicateVerdict(txc, deps, m);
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
    topicsPrefetched,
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
  await mutation.run({ tx: args.tx, env: args.env }, parsedValue);
  return args.wrapped.getCapture();
}

async function duplicateVerdict(
  txc: Pick<SqlClient, 'query' | 'run'>,
  deps: ReplayMutationDeps,
  m: MutationRow
): Promise<ReplayOutcome> {
  const contract = deps.registry[m.name];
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
  return storedReplayVerdict(txc, m.id);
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

type ParsedArgsJson =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false };

const MAY_HOLD_UNSTORABLE_ESCAPE = /\\u(?:0000|[dD][89a-fA-F][0-9a-fA-F]{2})/;

const isUnstorableString = (text: string): boolean =>
  text.includes('\0') || !text.isWellFormed();

function parseArgsJson(args: string): ParsedArgsJson {
  try {
    if (!args.isWellFormed() || MAY_HOLD_UNSTORABLE_ESCAPE.test(args)) {
      let unstorable = false;
      const value: unknown = JSON.parse(args, (key, entry: unknown) => {
        if (
          isUnstorableString(key) ||
          (typeof entry === 'string' && isUnstorableString(entry))
        )
          unstorable = true;
        return entry;
      });
      return unstorable ? { ok: false } : { ok: true, value };
    }
    return { ok: true, value: JSON.parse(args) as unknown };
  } catch (e) {
    if (e instanceof SyntaxError) return { ok: false };
    throw e;
  }
}

export type PreparedMutationInput =
  | {
      readonly ok: true;
      readonly mutation: NonNullable<MutationRegistry[string]>;
      readonly parsedValue: unknown;
    }
  | { readonly ok: false; readonly failure: MutationFailure };

export async function preparseMutationInput(
  registry: MutationRegistry,
  m: MutationRow
): Promise<PreparedMutationInput> {
  const mutation = registry[m.name];
  if (mutation === undefined) {
    return {
      ok: false,
      failure: {
        rule: m.name,
        code: 'UNKNOWN_MUTATION',
        message: 'Unknown operation.',
      },
    };
  }

  const rawArgs = parseArgsJson(m.args);
  if (!rawArgs.ok) {
    return {
      ok: false,
      failure: {
        rule: m.name,
        code: 'INVALID_ARGS',
        message: 'Malformed mutation args.',
      },
    };
  }

  const parsed = await parseStandardSchema(mutation.args, rawArgs.value);
  if (!parsed.ok) {
    const failure = present(
      schemaIssuesToFailures(parsed.issues, m.name)[0],
      'the first schema issue of a rejected mutation'
    );
    return { ok: false, failure };
  }

  return { ok: true, mutation, parsedValue: parsed.value };
}

type PreparedMutationReads = {
  readonly topicsPrefetched: boolean;
  readonly hintAuth: ReplayAuth | undefined;
};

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
  input.mutation.readAhead?.(txc, input.parsedValue, prefetchAuth);
  let topicsPrefetched = false;
  if (
    prefetchAuth !== undefined &&
    input.mutation.prefetchTopics !== undefined
  ) {
    const ctx = topicMapCtxFromEnv(prefetchAuth);
    const rows = input.mutation.prefetchTopics(input.parsedValue, ctx);
    if (rows.length > 0) {
      prefetchSaveWaveTopics(txc, rows, ctx);
      topicsPrefetched = true;
    }
  }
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
  const claimP = claimAppliedInTxn({ txc, deps, m });
  void claimP.catch(() => undefined);
  const auth = await hooks.settleAuth(deps.auth);
  const resolved: SettledReplayDeps = { ...deps, auth };
  if (!(await claimP)) return duplicateVerdict(txc, resolved, m);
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
  const mutation = deps.registry[m.name];
  const mapped = mapConstraintError(e, mutation?.constraintErrors);
  if (mapped !== undefined) {
    await hooks.recordMutationRejection(deps, m, mapped);
    return rejectedOutcome(mapped);
  }
  if (isMutationError(e)) {
    const failure = mutationErrorToFailure(e, m.name);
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
