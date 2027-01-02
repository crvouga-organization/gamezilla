import { SpanStatusCode, trace } from '@opentelemetry/api';
import { ATTR } from '@platform/observability-shared/attributes';
import {
  currentCorrelation,
  deserializeTraceContext,
} from '@platform/observability-shared/correlation';
import { EVENT, events } from '@platform/observability-shared/events';
import { bindIdentity } from '@platform/observability-shared/identity-scope';
import { withSpan } from '@platform/observability-shared/span';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import type { MutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import { managedInsertColumns } from '@platform/sync-engine-shared/managed-columns';
import { mutationOriginLink } from '@platform/sync-engine-shared/mutation-observability';
import type {
  ContentRules,
  MutationAuthorize,
  MutationFailure,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { MutationTxWrapper } from './mutation-lifecycle';
import {
  type PreparedMutationInput,
  preparseMutationInput,
  type ReplayTxnHooks,
  readDuplicateVerdict,
  recordRejectedInTxn,
  replayMutationCore,
  SingleMutationRollback,
} from './replay-mutation-engine';

export type { PreparedMutationInput };
export { preparseMutationInput, readDuplicateVerdict, SingleMutationRollback };

export type MutationRow = {
  readonly id: string;
  readonly name: string;
  readonly args: string;
  readonly clientId: string;
  readonly queueId?: string;
  readonly seq: number;
  readonly createdAt: string;
  readonly originTraceparent: string | null;
  readonly correlation?: {
    readonly sessionId: string;
    readonly buildSha: string;
  };
};

export type ReplayAuth = {
  readonly synthetic?: boolean;
  readonly actorId: string;
  readonly deviceId: string;
  readonly accountId: string | null;
  readonly isAnon: boolean;
  readonly authenticatedAtMs?: number;
};

type SettledReplayDeps = Omit<ReplayMutationDeps, 'auth'> & {
  readonly auth: ReplayAuth;
};

export type ReplayMutationDeps = {
  readonly serverDb: SqlClient;
  readonly runInSavepoint?: <T>(
    prepare: (tx: SqlClient) => void,
    body: (tx: SqlClient) => Promise<T>
  ) => Promise<T>;
  readonly preparsedInput?: PreparedMutationInput;
  readonly preparedValue?: unknown;
  readonly rewind: (auth?: ReplayAuth) => Promise<unknown>;
  readonly rejectOutsideTransaction?: boolean;
  readonly holdRecord?: (write: Promise<void>) => void;
  readonly deferRecord?: (start: () => Promise<void>) => void;
  readonly registry: MutationRegistry;
  readonly auth: ReplayAuth | Promise<ReplayAuth>;
  readonly authHint?: ReplayAuth | undefined;
  readonly sealWrites?: boolean;
  readonly now: () => number;
  readonly createId: CreateId;
  readonly authorize?: MutationAuthorize;
  readonly wrapMutationTx?: MutationTxWrapper;
  readonly turnGames?: TurnGames;
  readonly rooms?: RoomServicePort;
  readonly contentRulesAt?: (atMs: number) => ContentRules;
  readonly executors?: MutationExecutorRegistry;
  readonly topicMap?: TopicMap;
};

export type ReplayOutcome =
  | { readonly status: 'applied'; readonly capture: WriteCaptureSnapshot }
  | { readonly status: 'duplicate' }
  | {
      readonly status: 'rejected';
      readonly code: string;
      readonly message: string;
      readonly meta?: Readonly<Record<string, unknown>>;
    };

export const REPLAY_LOG_EVENTS = {
  persisted: EVENT.MUTATION_PERSISTED,
  rejected: EVENT.MUTATION_REJECTED,
} as const;

type LogDeps = {
  readonly now: () => number;
  readonly createId: CreateId;
  readonly auth: ReplayAuth;
};

async function settleAuth(
  auth: ReplayAuth | Promise<ReplayAuth>
): Promise<ReplayAuth> {
  const settled = await auth;
  bindIdentity({
    userId: settled.accountId ?? settled.actorId,
    deviceId: settled.deviceId,
  });
  return settled;
}

function originTraceId(traceparent: string | null): string | null {
  if (traceparent === null) return null;
  const origin = deserializeTraceContext(traceparent);
  return origin === undefined
    ? null
    : (trace.getSpanContext(origin)?.traceId ?? null);
}

async function appendObservabilityEvent(args: {
  readonly txc: Pick<SqlClient, 'run'>;
  readonly deps: LogDeps;
  readonly m: MutationRow;
  readonly eventName: string;
}): Promise<void> {
  const row = managedInsertColumns(args.deps.createId, args.deps.now);
  const traceId =
    currentCorrelation().traceId ?? originTraceId(args.m.originTraceparent);
  await args.txc.run(sql`
    INSERT INTO sync_engine_observability_events (
      id, event_name, user_id, session_id, device_id, mutation_id,
      trace_id, build_sha, created_at, updated_at, deleted_at
    ) VALUES (
      ${row.id}, ${args.eventName},
      ${args.deps.auth.accountId ?? args.deps.auth.actorId},
      ${args.m.correlation?.sessionId ?? null},
      ${args.deps.auth.deviceId}, ${args.m.id}, ${traceId},
      ${args.m.correlation?.buildSha ?? null},
      ${row.created_at}, ${row.updated_at}, ${null}
    )
  `);
}

function rememberPersisted(
  txc: Pick<SqlClient, 'run'>,
  deps: SettledReplayDeps,
  m: MutationRow
): Promise<void> {
  const observability = appendObservabilityEvent({
    txc,
    deps,
    m,
    eventName: REPLAY_LOG_EVENTS.persisted,
  });
  if (deps.holdRecord !== undefined) deps.holdRecord(observability);
  return observability;
}

function appendRejected(args: {
  readonly txc: Pick<SqlClient, 'run'>;
  readonly deps: LogDeps;
  readonly m: MutationRow;
}): Promise<void> {
  return appendObservabilityEvent({
    txc: args.txc,
    deps: args.deps,
    m: args.m,
    eventName: REPLAY_LOG_EVENTS.rejected,
  });
}

export async function recordMutationRejection(
  deps: Pick<ReplayMutationDeps, 'serverDb' | 'now' | 'createId' | 'auth'>,
  m: MutationRow,
  failure: MutationFailure
): Promise<void> {
  const auth = await deps.auth;
  bindIdentity({
    userId: auth.accountId ?? auth.actorId,
    deviceId: auth.deviceId,
  });
  await deps.serverDb.transaction(async (txc) => {
    await recordRejectedInTxn({
      txc,
      m,
      failure,
      deps: { ...deps, auth },
      appendRejected,
    });
  });
}

const txnHooks: ReplayTxnHooks = {
  settleAuth,
  rememberPersisted,
  appendRejected,
  recordMutationRejection,
};

export function replayMutation(
  deps: ReplayMutationDeps,
  m: MutationRow
): Promise<ReplayOutcome> {
  const originLink = mutationOriginLink(m.originTraceparent, m.createdAt, m.id);
  return withSpan(
    'mutation.replay',
    async (span) => {
      try {
        const outcome = await replayMutationCore(deps, m, txnHooks);
        if (outcome.status === 'applied') {
          events.mutationPersisted(span, m.id);
        } else if (outcome.status === 'rejected') {
          events.mutationRejected(span, m.id);
          span.setStatus({
            code: SpanStatusCode.ERROR,
            message: outcome.code,
          });
        }
        return outcome;
      } catch (error: unknown) {
        if (
          error instanceof SingleMutationRollback &&
          error.outcome.kind === 'rejected'
        ) {
          events.mutationRejected(span, m.id);
          span.setStatus({
            code: SpanStatusCode.ERROR,
            message: error.outcome.failure.code,
          });
        }
        throw error;
      }
    },
    {
      [ATTR.APP_MUTATION_ID]: m.id,
      [ATTR.APP_MUTATION_NAME]: m.name,
      ...(m.correlation === undefined
        ? {}
        : {
            [ATTR.SESSION_ID]: m.correlation.sessionId,
            [ATTR.APP_BUILD_SHA]: m.correlation.buildSha,
          }),
    },
    originLink === undefined ? undefined : { links: [originLink] }
  );
}
