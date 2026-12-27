import { canonicalJson } from '@platform/sync-engine-shared/canonical';
import type { QueryContract } from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import type { SyncQueryResponse } from '@platform/sync-engine-wire-client/query-wire-response';
import { markSweepFirst, mustAskAgain } from './first-answers';
import {
  applyMergeBatch,
  fitsMergeBatch,
  type SettledMerge,
} from './merge-batch';
import type { AnswerMerge } from './merge-program-batch';
import { isOptimisticPeerCacheKnownEmpty } from './optimistic-peer-rows';
import type { Held } from './scope-progress';
import type {
  SubscriptionSweepContext,
  SweepEntry,
} from './subscription-runtime-sweep';

const PERIOD_RETRY_MS = 1000;

export type Settlement = {
  readonly isCurrent: () => boolean;
  readonly heldWhenAsked?: Held | undefined;
  readonly keepHeldRows?: boolean;
};

async function fitsContract(
  contract: Extract<QueryContract, { readonly maxBytes: number }>,
  value: unknown
): Promise<boolean> {
  const parsed = await parseStandardSchema(contract.result, value);
  const size = new TextEncoder().encode(canonicalJson(value)).byteLength;
  return parsed.ok && size <= contract.maxBytes;
}

type OkResponse = Extract<SyncQueryResponse, { status: 'ok' }>;

type AnswerSettlement = {
  readonly work: AnswerMerge;
  readonly settle: (outcome: 'applied' | 'stale') => boolean;
};

async function resultAnswer(
  ctx: SubscriptionSweepContext,
  entry: SweepEntry,
  response: Extract<OkResponse, { result: unknown }>,
  settlement: Settlement
): Promise<AnswerSettlement | null> {
  const contract = ctx.queryRegistry?.[entry.spec.name];
  if (contract === undefined || !isResultQuery(contract)) {
    ctx.activity.fail(entry.scope, 'invalid');
    return null;
  }
  if ((entry.spec.period ?? null) !== response.result.period) {
    ctx.onQueryNotice?.(entry.scope, {
      code: 'period_mismatch',
      retryAfterMs: PERIOD_RETRY_MS,
    });
    return null;
  }
  if (!(await fitsContract(contract, response.result.value))) {
    ctx.activity.fail(entry.scope, 'invalid');
    markSweepFirst(entry);
    return null;
  }
  if (!settlement.isCurrent()) return null;
  return {
    work: {
      kind: 'result',
      input: {
        scopeHash: entry.scope,
        queryName: entry.spec.name,
        retention: contract.retention,
        checkpoint: response.checkpoint,
        heldWhenAsked: settlement.heldWhenAsked,
        hash: response.hash,
        result: response.result,
        isCurrent: settlement.isCurrent,
        pinned: ctx.pinnedScopes,
        limits: ctx.retention,
      },
    },
    settle: (outcome) => {
      if (!settlement.isCurrent()) return false;
      if (mustAskAgain(ctx, entry, outcome, settlement)) return false;
      if (outcome === 'applied') {
        ctx.recordSources(entry.scope, response.result.sources);
        ctx.activity.succeeded(entry.scope);
      }
      markSweepFirst(entry);
      ctx.onSynced();
      ctx.onScopeSettled?.(entry.scope);
      return outcome === 'applied';
    },
  };
}

function entityAnswer(
  ctx: SubscriptionSweepContext,
  entry: SweepEntry,
  response: Extract<OkResponse, { tables: unknown }>,
  settlement: Settlement
): AnswerSettlement {
  let rebasedPending = false;
  return {
    work: {
      kind: 'full',
      input: {
        scopeHash: entry.scope,
        queryName: entry.spec.name,
        checkpoint: response.checkpoint,
        heldWhenAsked: settlement.heldWhenAsked,
        ...(settlement.keepHeldRows === true ? { keepHeldRows: true } : {}),
        hash: response.hash,
        tables: response.tables,
        isCurrent: settlement.isCurrent,
        onRebasedPending: () => {
          rebasedPending = true;
        },
      },
    },
    settle: (outcome) => {
      if (!settlement.isCurrent()) return false;
      if (mustAskAgain(ctx, entry, outcome, settlement)) return false;
      ctx.activity.succeeded(entry.scope);
      markSweepFirst(entry);
      ctx.onSynced();
      ctx.onScopeSettled?.(entry.scope);
      return (
        outcome === 'applied' &&
        !rebasedPending &&
        isOptimisticPeerCacheKnownEmpty(ctx.db)
      );
    },
  };
}

export async function answerOf(
  ctx: SubscriptionSweepContext,
  entry: SweepEntry,
  response: OkResponse,
  settlement: Settlement
): Promise<AnswerSettlement | null> {
  return 'result' in response
    ? resultAnswer(ctx, entry, response, settlement)
    : entityAnswer(ctx, entry, response, settlement);
}

export type AnswerBatch = {
  readonly add: (merge: SettledMerge) => Promise<void>;
  readonly save: () => Promise<void>;
};

export function createAnswerBatch(ctx: SubscriptionSweepContext): AnswerBatch {
  let waiting: SettledMerge[] = [];
  const save = async (): Promise<void> => {
    if (waiting.length === 0) return;
    const merges = waiting;
    waiting = [];
    await applyMergeBatch(ctx.getMergeDeps(), merges);
  };
  return {
    save,
    async add(merge) {
      if (!fitsMergeBatch(waiting, merge)) await save();
      waiting.push(merge);
    },
  };
}
