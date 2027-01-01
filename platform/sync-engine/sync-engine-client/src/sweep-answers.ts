import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { canonicalJson } from '@platform/sync-engine-shared/canonical';
import { isHeldByNewOwner } from '@platform/sync-engine-shared/owner-changes';
import type { QueryContract } from '@platform/sync-engine-shared/queries-types';
import { isResultQuery } from '@platform/sync-engine-shared/queries-types';
import { parseStandardSchema } from '@platform/sync-engine-shared/standard-schema';
import { localQueryDb } from '@platform/sync-engine-snapshots-client/local-scope-hash';
import type { SyncQueryResponse } from '@platform/sync-engine-wire-client/query-wire-response';
import { bookmarkToHold } from './held-bookmarks';
import {
  type AnswerMerge,
  applyMergeBatch,
  fitsMergeBatch,
  type SettledMerge,
} from './merge-batch';
import { isOptimisticPeerCacheKnownEmpty } from './optimistic-peer-rows';
import type { Held } from './scope-progress';
import { ensureMissingEntitySnapshots } from './subscription-cache-keys';
import type { PendingEntry } from './subscription-pending';
import type {
  SubscriptionSweepContext,
  SweepEntry,
} from './subscription-runtime-sweep';

const MOST_OUTDATED_FIRST_ANSWERS = 3;

function hasWaitedLongEnough(entry: PendingEntry): boolean {
  return entry.outdatedFirstAnswers >= MOST_OUTDATED_FIRST_ANSWERS;
}

export function askedFor(
  _entry: PendingEntry,
  held: Held | undefined
): {
  readonly heldWhenAsked?: Held | undefined;
  readonly keepHeldRows: boolean;
} {
  const heldWhenAsked = held;
  return {
    heldWhenAsked,
    keepHeldRows: held !== undefined && heldWhenAsked === undefined,
  };
}

export function mustAskAgain(
  ctx: { readonly askAgain?: (scope: string) => void },
  entry: PendingEntry,
  outcome: 'applied' | 'stale',
  asked: { readonly heldWhenAsked?: Held | undefined }
): boolean {
  if (outcome === 'applied') {
    if (hasWaitedLongEnough(entry)) ctx.askAgain?.(entry.scope);
    entry.outdatedFirstAnswers = 0;
    return false;
  }
  ctx.askAgain?.(entry.scope);
  if (asked.heldWhenAsked?.checkpoint !== null) return false;
  entry.outdatedFirstAnswers += 1;
  return true;
}

export function markSweepFirst(entry: PendingEntry): void {
  if (entry.firstDone) return;
  entry.firstDone = true;
  entry.resolveFirst();
}

export function isHttpNetworkError(error: unknown): boolean {
  return (
    error instanceof HttpNetworkError ||
    (error instanceof Error && error.name === 'HttpNetworkError')
  );
}

export function markFirstOnNetworkError(
  active: readonly PendingEntry[],
  gens: Map<string, number>,
  ctx: { readonly isRunning: () => boolean }
): void {
  for (const entry of active) {
    if (entry.spec.settleOnNetworkError !== true) continue;
    if (gens.get(entry.scope) !== entry.generation) continue;
    if (!ctx.isRunning() || entry.stopped) continue;
    entry.leftUnasked ||= !entry.firstDone;
    markSweepFirst(entry);
  }
}

export function waitForFirstAnswers(
  entries: ReadonlyMap<string, PendingEntry>,
  scopes?: readonly string[]
): Promise<void> {
  const waits: Promise<void>[] = [];
  for (const key of scopes === undefined ? entries.keys() : new Set(scopes)) {
    const entry = entries.get(key);
    if (entry) waits.push(entry.firstSync);
  }
  return Promise.all(waits).then(() => undefined);
}

const PERIOD_RETRY_MS = 1000;

export type Settlement = {
  readonly isCurrent: () => boolean;
  readonly heldWhenAsked?: Held | undefined;
  readonly keepHeldRows?: boolean;
  readonly bookmarkSent?: string | undefined;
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
        ctx.positions?.confirmed(entry.scope);
      }
      markSweepFirst(entry);
      ctx.onSynced();
      ctx.onScopeSettled?.(entry.scope);
      return outcome === 'applied';
    },
  };
}

async function entityAnswer(
  ctx: SubscriptionSweepContext,
  entry: SweepEntry,
  response: Extract<OkResponse, { tables: unknown }>,
  settlement: Settlement
): Promise<AnswerSettlement> {
  let rebasedPending = false;
  const list = {
    db: ctx.db,
    query: ctx.queryRegistry?.[entry.spec.name],
    params: entry.spec.params,
    env: ctx.getMergeDeps().env,
  };
  const askedFrom = await bookmarkToHold(list, settlement.bookmarkSent);
  const bookmark = await bookmarkToHold(list, response.bookmark);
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
        stamp: response.stamp,
        askedFrom,
        bookmark,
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
      if (outcome === 'applied')
        ctx.positions?.confirmed(entry.scope, response.snapshotPosition);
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
  readonly finish: () => Promise<void>;
};

export function createAnswerBatch(ctx: SubscriptionSweepContext): AnswerBatch {
  let waiting: SettledMerge[] = [];
  const refused: unknown[] = [];
  const save = async (): Promise<void> => {
    if (waiting.length === 0) return;
    const merges = waiting;
    waiting = [];
    try {
      await applyMergeBatch(ctx.getMergeDeps(), merges);
    } catch (error) {
      refused.push(error);
    }
  };
  return {
    save,
    async add(merge) {
      if (!fitsMergeBatch(waiting, merge)) await save();
      waiting.push(merge);
    },
    async finish() {
      await save();
      if (refused.length > 0) throw refused[0];
    },
  };
}

type DeviceAnswerContext = Pick<
  SubscriptionSweepContext,
  | 'db'
  | 'queryRegistry'
  | 'getMergeDeps'
  | 'activity'
  | 'isRunning'
  | 'onScopeSettled'
>;

async function judge(ctx: DeviceAnswerContext, entry: SweepEntry) {
  const { generation } = entry;
  const contract = ctx.queryRegistry?.[entry.spec.name];
  const { actorId } = ctx.getMergeDeps().env;
  const held = await isHeldByNewOwner(
    contract,
    { db: localQueryDb(ctx.db), env: { actorId } },
    entry.spec.params
  );
  return { entry, generation, contract, held };
}

export async function answerFromDevice(
  ctx: DeviceAnswerContext,
  active: readonly SweepEntry[]
): Promise<readonly SweepEntry[]> {
  const judged = await Promise.all(active.map((entry) => judge(ctx, entry)));
  const open = judged.filter((item) => !item.held).map((item) => item.entry);
  await ensureMissingEntitySnapshots(
    ctx.db,
    judged.filter((item) => item.entry.watchers > 0 && item.held),
    ctx.getMergeDeps().env.now().toISOString()
  );
  if (!ctx.isRunning()) return [];
  for (const { entry, generation, held } of judged) {
    if (entry.stopped || entry.generation !== generation) continue;
    if (!held && entry.watchers > 0) continue;
    if (held) ctx.activity.succeeded(entry.scope);
    else entry.leftUnasked = true;
    markSweepFirst(entry);
    ctx.onScopeSettled?.(entry.scope);
  }
  return open;
}
