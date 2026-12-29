import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { MutationUploadResult } from '@platform/sync-engine-client/mutation-upload-queue';
import type { QueryRequest } from '@platform/sync-engine-client/subscription-runtime';
import type { MutationExecutorRegistry } from '@platform/sync-engine-results-shared/mutation-executor';
import type { ResultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import { changesBehindReader } from '@platform/sync-engine-server/bookmarked-query';
import { publishPushMessages } from '@platform/sync-engine-server/notify-channels';
import { prepareMutationPush } from '@platform/sync-engine-server/prepare-mutation-push';
import { processMutationsBatch } from '@platform/sync-engine-server/process-mutations-batch';
import type { MutationRow } from '@platform/sync-engine-server/replay-mutation';
import { runQuery } from '@platform/sync-engine-server/run-query';
import type { ComposedQueryEnv } from '@platform/sync-engine-server/run-result-query';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import type { QueryRegistry } from '@platform/sync-engine-shared/queries-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import type { QueryResponse } from '@platform/sync-engine-shared/v2';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { HarnessHandleMutationsOpts } from './http-bridge-types';
import { UNRESTRICTED_CONTENT } from './unrestricted-content';

export type HarnessServerAuth = {
  readonly actorId: string;
  readonly deviceId: string;
  readonly accountId: string | null;
  readonly isAnon: boolean;
};

export type HarnessServerHandlerCtx = {
  readonly db: SqlClient;
  readonly now: () => number;
  readonly createId: CreateId;
  readonly pubsub: PubSub;
  readonly resolveAuth: (clientId: string) => HarnessServerAuth;
  readonly mutations: MutationRegistry;
  readonly queries: QueryRegistry;
  readonly runners?: ResultRunnerRegistry;
  readonly executors?: MutationExecutorRegistry;
  readonly composed?: ComposedQueryEnv;
  readonly onOperationsAccepted?: () => void;
  readonly getAuth: () => HarnessServerAuth;
  readonly setAuth: (auth: HarnessServerAuth) => void;
  readonly nextCheckpoint: () => string;
  readonly rowImageFanout: boolean;
  readonly topicMap?: TopicMap;
  readonly shouldFailPublish?: () => boolean;
};

async function notifyApplied(args: {
  readonly ctx: HarnessServerHandlerCtx;
  readonly auth: HarnessServerAuth;
  readonly captures: readonly WriteCaptureSnapshot[];
  readonly label: string;
}): Promise<ReadonlyMap<Topic, string>> {
  if (args.captures.length === 0) return new Map();
  const push = await prepareMutationPush({
    db: args.ctx.db,
    auth: args.auth,
    captures: args.captures,
    topicMap: args.ctx.topicMap,
    rowImageFanout: args.ctx.rowImageFanout,
    now: args.ctx.now,
  });
  if (args.ctx.shouldFailPublish?.() !== true) {
    await publishPushMessages({
      ...push,
      pubsub: args.ctx.pubsub,
      checkpoint: args.ctx.nextCheckpoint(),
      label: args.label,
    });
  }
  return push.pushSeqs;
}

export function createHandleMutations(
  ctx: HarnessServerHandlerCtx
): (
  rows: readonly MutationRow[],
  opts?: HarnessHandleMutationsOpts
) => Promise<MutationUploadResult> {
  return async (rows, opts) => {
    if (rows[0] !== undefined) {
      ctx.setAuth(ctx.resolveAuth(rows[0].clientId));
    }
    const stickyAuth = ctx.getAuth();
    const failAfter = opts?.failInsideTxnAfter;
    const result = await ctx.db.transaction(async (tx) =>
      processMutationsBatch({
        transaction: tx,
        registry: ctx.mutations,
        auth: stickyAuth,
        mutations: rows,
        now: ctx.now,
        createId: ctx.createId,
        contentRulesAt: () => UNRESTRICTED_CONTENT,
        ...(ctx.executors === undefined ? {} : { executors: ctx.executors }),
        ...(failAfter !== undefined
          ? {
              onAfterMutation: (index) => {
                if (index === failAfter) {
                  opts?.onArmed?.();
                  throw new Error('harness: fail inside mutations txn');
                }
              },
            }
          : {}),
      })
    );
    if (result.accepted > 0) ctx.onOperationsAccepted?.();
    const captures = result.applied.map((a) => a.capture);
    const checkpoints = await notifyApplied({
      ctx,
      auth: stickyAuth,
      captures,
      label: result.applied.map((a) => a.name).join(','),
    });
    return {
      ok: true as const,
      serverTimeMs: ctx.now(),
      verdicts: [...result.verdicts],
      ackSeq: result.ackSeq,
      ...(checkpoints.size > 0
        ? { topicPushSeqs: Object.fromEntries(checkpoints) }
        : {}),
      ...(result.repeated ? { repeated: true as const } : {}),
    };
  };
}

export function createHandleQuery(
  ctx: HarnessServerHandlerCtx
): (request: QueryRequest, auth: HarnessServerAuth) => Promise<QueryResponse> {
  const now = (): Date => new Date(ctx.now());
  return (request, auth) =>
    runQuery(
      {
        db: ctx.db,
        registry: ctx.queries,
        ...(ctx.runners === undefined ? {} : { runners: ctx.runners }),
        ...(ctx.composed === undefined ? {} : { composed: ctx.composed }),
        auth: {
          ...auth,
          now,
        },
        nextCheckpoint: ctx.nextCheckpoint,
        strictQueryLimits: true,
        changesBehindBookmarks: changesBehindReader(ctx.db, auth.actorId),
      },
      {
        name: request.name,
        params: request.params,
        ...(request.lastHash !== undefined
          ? { lastHash: request.lastHash }
          : {}),
        ...(request.bookmark !== undefined
          ? { bookmark: request.bookmark }
          : {}),
        ...(request.checkpoint !== undefined
          ? { checkpoint: request.checkpoint }
          : {}),
        ...(request.version !== undefined ? { version: request.version } : {}),
        ...(request.period !== undefined ? { period: request.period } : {}),
      }
    );
}
