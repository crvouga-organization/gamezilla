import { assert } from '@platform/assert-shared/singleton';
import { settleAll } from '@platform/async-shared/settle-all';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { propagateRequestMeta } from '@platform/sql-client-shared/statement-cache';
import { isTransientConflict } from '@platform/sql-client-shared/transient-conflict';
import { raw } from '@platform/sql-shared/sql';
import type { MutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import { MAX_MUTATIONS_BATCH } from '@platform/sync-engine-shared/bounds';
import type {
  ContentRules,
  MutationAuthorize,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import { isServerMutation } from '@platform/sync-engine-shared/mutations-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { MutationTxWrapper } from './mutation-lifecycle';
import type {
  MutationRow,
  PreparedMutationInput,
  ReplayAuth,
  ReplayMutationDeps,
  ReplayOutcome,
} from './replay-mutation';
import { replayMutation, SingleMutationRollback } from './replay-mutation';

type MutationVerdict =
  | { readonly mutationId: string; readonly status: 'applied' }
  | {
      readonly mutationId: string;
      readonly status: 'rejected';
      readonly code: string;
      readonly message: string;
    };

type AppliedMutationRef = {
  readonly mutationId: string;
  readonly name: string;
  readonly argsJson: string;
  readonly capture: WriteCaptureSnapshot;
};

export type ProcessMutationsBatchResult = {
  readonly ok: true;
  readonly verdicts: readonly MutationVerdict[];
  readonly applied: readonly AppliedMutationRef[];
  readonly ackSeq: number;
  readonly accepted: number;
  readonly repeated: boolean;
};

export type ProcessMutationsBatchDeps = {
  readonly transaction: SqlClient;
  readonly registry: MutationRegistry;
  readonly auth: ReplayAuth | Promise<ReplayAuth>;
  readonly authHint?: ReplayAuth | undefined;
  readonly mutations: readonly MutationRow[];
  readonly preparsedInputs?: ReadonlyMap<MutationRow, PreparedMutationInput>;
  readonly preparedValues?: ReadonlyMap<MutationRow, unknown>;
  readonly now: () => number;
  readonly createId: CreateId;
  readonly authorize?: MutationAuthorize;
  readonly wrapMutationTx?: MutationTxWrapper;
  readonly turnGames?: TurnGames;
  readonly rooms?: RoomServicePort;
  readonly contentRulesAt?: (atMs: number) => ContentRules;
  readonly executors?: MutationExecutorRegistry;
  readonly topicMap?: TopicMap;
  readonly onAfterMutation?: (index: number) => void;
  readonly singleMutationOuterTx?: boolean;
};

export function singleResult(
  registry: MutationRegistry,
  { id: mutationId, seq: ackSeq, name }: MutationRow,
  outcome: ReplayOutcome
): ProcessMutationsBatchResult {
  if (outcome.status === 'rejected') {
    const { code, message, meta } = outcome;
    const refusal = {
      mutationId,
      status: 'rejected',
      code,
      message,
      ...(meta === undefined ? {} : { meta }),
    } as const;
    const counts = { ackSeq, accepted: 0, repeated: false };
    return { ok: true, verdicts: [refusal], applied: [], ...counts };
  }
  return {
    ok: true,
    verdicts: [{ mutationId, status: 'applied' }],
    applied: [],
    ackSeq,
    accepted: isLeftToWorker(registry, { name }) ? 1 : 0,
    repeated: outcome.status === 'duplicate',
  };
}

export function repeatedAmong(
  saves: readonly MutationRow[],
  { repeated, applied, verdicts }: ProcessMutationsBatchResult
): readonly MutationRow[] {
  if (!repeated) return [];
  const appliedNow = new Set(applied.map(({ mutationId }) => mutationId));
  const saved = new Set(
    verdicts
      .filter(({ status }) => status === 'applied')
      .map(({ mutationId }) => mutationId)
  );
  return saves.filter(({ id }) => saved.has(id) && !appliedNow.has(id));
}

type AlongsideLastRecord<T> = (
  result: ProcessMutationsBatchResult,
  flushDeferred: () => void
) => Promise<T>;

export async function processMutationsBatch<T = undefined>(
  deps: ProcessMutationsBatchDeps,
  alongside?: AlongsideLastRecord<T>
): Promise<ProcessMutationsBatchResult & { readonly alongside?: T }> {
  assert.ok(
    deps.mutations.length <= MAX_MUTATIONS_BATCH,
    'mutation batch size'
  );
  const sorted = [...deps.mutations].sort((a, b) => a.seq - b.seq);
  const verdicts: MutationVerdict[] = [];
  const applied: AppliedMutationRef[] = [];
  let ackSeq = 0;
  let accepted = 0;
  let repeated = false;
  let trailing = heldWrites();
  let settledAuth: ReplayAuth | undefined =
    deps.auth instanceof Promise ? undefined : deps.auth;
  if (deps.auth instanceof Promise) {
    void deps.auth.then(
      (auth) => {
        settledAuth = auth;
      },
      () => undefined
    );
  }

  const useOuterTxWithoutSavepoint =
    sorted.length === 1 && deps.singleMutationOuterTx === true;
  for (const [index, row] of sorted.entries()) {
    const writes = heldWrites();
    const preparsedInput = deps.preparsedInputs?.get(row);
    const preparedValue = deps.preparedValues?.get(row);
    const isFinal = index === sorted.length - 1;
    const outcome: ReplayOutcome = await replayBehind(trailing, () =>
      replayMutation(
        replayDeps(
          settledAuth === undefined ? deps : { ...deps, auth: settledAuth },
          {
            final: isFinal,
            hold: writes.hold,
            defer:
              isFinal && alongside !== undefined
                ? writes.holdDeferred
                : undefined,
            withoutSavepoint: useOuterTxWithoutSavepoint,
          },
          row,
          { preparsedInput, preparedValue }
        ),
        row
      )
    );
    trailing = writes;
    const entry = verdictOf(deps.registry, row, outcome);
    verdicts.push(entry.verdict);
    if (entry.applied !== null) applied.push(entry.applied);
    if (entry.accepted) accepted += 1;
    if (outcome.status === 'duplicate') repeated = true;
    ackSeq = Math.max(ackSeq, row.seq);
    deps.onAfterMutation?.(index);
  }

  assert.equals(verdicts.length, sorted.length, 'mutation verdict count');

  const counts = { ackSeq, accepted, repeated };
  const result = { ok: true, verdicts, applied, ...counts } as const;
  return settleAlongside(result, trailing, alongside);
}

type HeldWrites = {
  readonly hold: (write: Promise<unknown>) => void;
  readonly holdDeferred: (start: () => Promise<void>) => void;
  readonly startDeferred: () => void;
  readonly settleStarted: () => Promise<void>;
  readonly written: () => Promise<void>;
};

function heldWrites(): HeldWrites {
  const held: Promise<unknown>[] = [];
  const deferred: (() => Promise<void>)[] = [];
  const hold = (write: Promise<unknown>) => {
    write.catch(() => undefined);
    held.push(write);
  };
  const startDeferred = () => {
    if (deferred.length === 0) return;
    const pending = deferred.splice(0);
    for (const start of pending) {
      const write = start();
      if (!held.includes(write)) hold(write);
    }
  };
  return {
    hold,
    holdDeferred: (start) => {
      deferred.push(start);
    },
    startDeferred,
    settleStarted: async () => {
      await settleAll(held);
    },
    written: async () => {
      startDeferred();
      await settleAll(held);
    },
  };
}

async function replayBehind(
  earlier: HeldWrites,
  replay: () => Promise<ReplayOutcome>
): Promise<ReplayOutcome> {
  const written = earlier.written();
  const replayed = replay();
  await Promise.allSettled([written, replayed]);
  await written;
  return replayed;
}

type HeldMutation = {
  readonly final: boolean;
  readonly hold: HeldWrites['hold'];
  readonly defer: HeldWrites['holdDeferred'] | undefined;
  readonly withoutSavepoint: boolean;
};

function savepointHooks(
  deps: ProcessMutationsBatchDeps,
  held: HeldMutation,
  row: MutationRow
): Pick<
  ReplayMutationDeps,
  'serverDb' | 'runInSavepoint' | 'rewind' | 'rejectOutsideTransaction'
> {
  if (held.withoutSavepoint) {
    return {
      serverDb: deps.transaction,
      runInSavepoint: (prepare, body) => {
        prepare(deps.transaction);
        return body(deps.transaction);
      },
      rewind: async (auth) => {
        const settled = auth ?? (await deps.auth);
        throw new SingleMutationRollback(row, settled, { kind: 'duplicate' });
      },
      rejectOutsideTransaction: true,
    };
  }
  return {
    serverDb: replaySavepoint(deps.transaction, held),
    runInSavepoint: (prepare, body) =>
      runWithSavepoint(deps.transaction, held, prepare, body),
    rewind: () =>
      deps.transaction.run(raw('ROLLBACK TO SAVEPOINT sync_engine_mutation')),
  };
}

function optionalReplayDeps(
  deps: ProcessMutationsBatchDeps,
  prepared: {
    readonly preparsedInput: PreparedMutationInput | undefined;
    readonly preparedValue: unknown;
  }
) {
  return {
    ...(prepared.preparsedInput === undefined
      ? {}
      : { preparsedInput: prepared.preparsedInput }),
    ...(prepared.preparedValue === undefined
      ? {}
      : { preparedValue: prepared.preparedValue }),
    ...(deps.authHint === undefined ? {} : { authHint: deps.authHint }),
    ...(deps.authorize !== undefined ? { authorize: deps.authorize } : {}),
    ...(deps.wrapMutationTx === undefined
      ? {}
      : { wrapMutationTx: deps.wrapMutationTx }),
  };
}

function replayDeps(
  deps: ProcessMutationsBatchDeps,
  held: HeldMutation,
  row: MutationRow,
  prepared: {
    readonly preparsedInput: PreparedMutationInput | undefined;
    readonly preparedValue: unknown;
  }
): ReplayMutationDeps {
  return {
    ...savepointHooks(deps, held, row),
    ...optionalReplayDeps(deps, prepared),
    holdRecord: held.hold,
    ...(held.defer === undefined ? {} : { deferRecord: held.defer }),
    registry: deps.registry,
    auth: deps.auth,
    sealWrites: held.final,
    now: deps.now,
    createId: deps.createId,
    ...(deps.turnGames === undefined ? {} : { turnGames: deps.turnGames }),
    ...(deps.rooms === undefined ? {} : { rooms: deps.rooms }),
    ...(deps.contentRulesAt !== undefined
      ? { contentRulesAt: deps.contentRulesAt }
      : {}),
    ...(deps.executors === undefined ? {} : { executors: deps.executors }),
    ...(deps.topicMap === undefined ? {} : { topicMap: deps.topicMap }),
  };
}

async function settleAlongside<T>(
  result: ProcessMutationsBatchResult,
  trailing: HeldWrites,
  alongside: AlongsideLastRecord<T> | undefined
): Promise<ProcessMutationsBatchResult & { readonly alongside?: T }> {
  if (alongside === undefined) {
    await trailing.written();
    return result;
  }
  const followed = alongside(result, trailing.startDeferred);
  const [followedResult] = await Promise.allSettled([followed]);
  if (followedResult.status === 'fulfilled') trailing.startDeferred();
  await trailing.settleStarted();
  if (followedResult.status === 'rejected') throw followedResult.reason;
  return { ...result, alongside: followedResult.value };
}

export function isLeftToWorker(
  registry: MutationRegistry,
  { name }: Pick<MutationRow, 'name'>
): boolean {
  const contract = registry[name];
  return contract !== undefined && isServerMutation(contract);
}

function verdictOf(
  registry: MutationRegistry,
  row: MutationRow,
  outcome: ReplayOutcome
): {
  readonly verdict: MutationVerdict;
  readonly applied: AppliedMutationRef | null;
  readonly accepted: boolean;
} {
  if (outcome.status === 'rejected')
    return {
      verdict: {
        mutationId: row.id,
        status: 'rejected',
        code: outcome.code,
        message: outcome.message,
        ...(outcome.meta === undefined ? {} : { meta: outcome.meta }),
      },
      applied: null,
      accepted: false,
    };
  const verdict: MutationVerdict = { mutationId: row.id, status: 'applied' };
  const accepted = isLeftToWorker(registry, row);
  if (outcome.status !== 'applied') return { verdict, applied: null, accepted };
  return {
    verdict,
    applied: {
      mutationId: row.id,
      name: row.name,
      argsJson: row.args,
      capture: outcome.capture,
    },
    accepted,
  };
}

async function runWithSavepoint<T>(
  tx: SqlClient,
  held: HeldMutation,
  prepare: (tx: SqlClient) => void,
  body: (tx: SqlClient) => Promise<T>
): Promise<T> {
  let savepointFailed = false;
  let savepointError: unknown;
  const savepoint = tx
    .run(raw('SAVEPOINT sync_engine_mutation'))
    .catch((error: unknown) => {
      savepointFailed = true;
      savepointError = error;
    });
  prepare(tx);
  try {
    const result = await body(tx);
    await savepoint;
    if (savepointFailed) throw savepointError;
    const applied =
      typeof result === 'object' &&
      result !== null &&
      'status' in result &&
      result.status === 'applied';
    if (!applied) await tx.run(raw('RELEASE SAVEPOINT sync_engine_mutation'));
    else if (!held.final)
      held.hold(tx.run(raw('RELEASE SAVEPOINT sync_engine_mutation')));
    return result;
  } catch (error) {
    await savepoint;
    if (savepointFailed) throw savepointError;
    if (isTransientConflict(error)) throw error;
    await tx.run(raw('ROLLBACK TO SAVEPOINT sync_engine_mutation'));
    await tx.run(raw('RELEASE SAVEPOINT sync_engine_mutation'));
    throw error;
  }
}

function replaySavepoint(tx: SqlClient, held: HeldMutation): SqlClient {
  return propagateRequestMeta(tx, {
    connect: () => tx.connect(),
    disconnect: () => Promise.resolve(),
    query: (q) => tx.query(q),
    run: (q) => tx.run(q),
    prepare: (q) => tx.prepare(q),
    transaction: (body) => runWithSavepoint(tx, held, () => undefined, body),
  });
}
