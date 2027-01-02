import { beginSyncMeasurement } from '@platform/observability-shared/metric-contract';
import { isEverybodysTopic, type Topic } from '@platform/pubsub-shared/topic';
import { warnPush } from '@platform/sync-engine-shared/is-pubsub-closed-error';
import type { PushAppliedClock } from '@platform/sync-engine-shared/push-applied';
import {
  compareCheckpoint,
  isContiguousNext,
  raiseScopeCheckpoints,
  readLastPushSeq,
  recordPushApplied,
} from '@platform/sync-engine-shared/push-applied';
import { fanoutRowsWithinCap } from '@platform/sync-engine-shared/select-fanout-rows';
import type { PushMessage } from '@platform/sync-engine-shared/v2';
import type { OwnSave } from '@platform/sync-engine-snapshots-client/list-positions';
import { applyRowImages } from './merge';
import {
  listsReached,
  noteApplied,
  noteHeard,
  rowsNotSavedLater,
} from './push-lists';
import type { OrderedPush, PushSubscriptions } from './push-subscriptions';
import {
  filterScopesByTables,
  inTopicOrder,
  parsePush,
  resultScopesAmong,
} from './push-subscriptions';
import type { RowPush } from './scope-progress';

async function fenceScopesAtPush(
  bag: PushSubscriptions,
  topic: Topic,
  payload: PushMessage
): Promise<void> {
  if (payload.checkpoint === undefined) return;
  const topicScopes = bag.topicToScopes.get(topic);
  if (topicScopes === undefined) return;
  const scopes = filterScopesByTables(bag, topicScopes, payload.tables);
  if (scopes.size === 0) return;
  try {
    await raiseScopeCheckpoints(
      bag.options.db,
      [...scopes],
      payload.checkpoint,
      { now: bag.options.now }
    );
  } catch (error) {
    warnPush('[push] scope checkpoint fence failed', topic, error);
  }
}

function rowPushOf(
  bag: PushSubscriptions,
  topic: Topic,
  payload: OrderedPush,
  scopes: ReadonlySet<string>
): RowPush {
  const computed = resultScopesAmong(bag, scopes);
  const names = new Map(
    bag.options.runtime.listActive().map(({ scope, name }) => [scope, name])
  );
  return {
    topic,
    pushSeq: payload.pushSeq,
    checkpoint: payload.checkpoint,
    holdsAllUpTo: payload.holdsAllUpTo,
    scopes: [...scopes].map((scope) => ({
      scope,
      queryName: names.get(scope),
    })),
    rowScopes: new Set([...scopes].filter((scope) => !computed.has(scope))),
  };
}

type Reach = {
  readonly scopes: Set<string>;
  readonly fed: readonly string[];
};

function fanoutOf(bag: PushSubscriptions, topic: Topic, payload: PushMessage) {
  const { rowImageFanout, getMergeDeps } = bag.options;
  const { rows } = payload;
  if (rowImageFanout !== true || getMergeDeps === undefined) return undefined;
  if (rows === undefined || !fanoutRowsWithinCap(rows)) return undefined;
  return { rows: rowsNotSavedLater(bag, topic, payload), getMergeDeps };
}

async function tryApplyRows(
  bag: PushSubscriptions,
  topic: Topic,
  payload: OrderedPush,
  { scopes, fed }: Reach
): Promise<boolean> {
  const fanout = fanoutOf(bag, topic, payload);
  if (fanout === undefined) return false;
  const { rows, getMergeDeps } = fanout;
  const { saves } = bag.options.runtime.checks.positions;
  try {
    const push = rowPushOf(bag, topic, payload, scopes);
    const outcome = await applyRowImages(getMergeDeps(), rows, push);
    if (outcome !== 'applied') return false;
    const number = payload.pushSeq;
    noteApplied(bag, topic, {
      number,
      coversFrom: payload.coversFromPushSeq,
      saves,
      rows,
      shownIn: fed,
    });
    return true;
  } catch (error) {
    warnPush('[push] row fanout apply failed; falling back', topic, error);
    return false;
  }
}

async function tryApplyInOrder(
  bag: PushSubscriptions,
  topic: Topic,
  payload: OrderedPush,
  reach: Reach
): Promise<boolean> {
  if (bag.pendingTopicPushSeqs.has(topic)) return false;
  const clock: PushAppliedClock = { now: bag.options.now };
  const last = await readLastPushSeq(bag.options.db, topic, clock);
  const { positions } = bag.options.runtime.checks;
  const covers = payload.coversFromPushSeq;
  const isNext =
    isContiguousNext(last, payload.pushSeq) ||
    (covers !== undefined && isContiguousNext(last, covers)) ||
    positions.isNext(topic, payload.pushSeq, reach.fed) ||
    (covers !== undefined && positions.isNext(topic, covers, reach.fed));
  if (!isNext) return false;
  if (!(await tryApplyRows(bag, topic, payload, reach))) return false;
  try {
    await recordPushApplied(bag.options.db, topic, payload.pushSeq, clock);
    return true;
  } catch (error) {
    warnPush('[push] recordPushApplied failed; falling back', topic, error);
    return false;
  }
}

async function tryApplyAheadOfRefetch(
  bag: PushSubscriptions,
  topic: Topic,
  payload: OrderedPush,
  { scopes }: Reach
): Promise<boolean> {
  if (payload.checkpoint === undefined) return false;
  const fetching = bag.pendingTopicPushSeqs.get(topic);
  if (
    fetching !== undefined &&
    compareCheckpoint(payload.pushSeq, fetching) <= 0
  ) {
    return false;
  }
  if (!(await tryApplyRows(bag, topic, payload, { scopes, fed: [] })))
    return false;
  wakeRefetch(bag, topic, payload, scopes);
  return true;
}

function isAlreadyApplied(
  lastPushSeq: string | null,
  pushSeq: string
): boolean {
  return lastPushSeq !== null && compareCheckpoint(pushSeq, lastPushSeq) <= 0;
}

function wakeRefetch(
  bag: PushSubscriptions,
  topic: Topic,
  payload: PushMessage,
  scopes: Set<string>
): void {
  const fetching = bag.pendingTopicPushSeqs.get(topic);
  if (
    fetching === undefined ||
    compareCheckpoint(payload.pushSeq, fetching) > 0
  )
    bag.pendingTopicPushSeqs.set(topic, payload.pushSeq);
  wakeLists(bag, topic, [...scopes]);
}

function wakeLists(
  bag: PushSubscriptions,
  topic: Topic,
  scopes: readonly string[]
): void {
  const { runtime } = bag.options;
  if (isEverybodysTopic(topic)) runtime.checks.askInTurn(scopes);
  else runtime.wakeScopes(scopes);
}

async function readLastPushSeqOrWarn(
  bag: PushSubscriptions,
  topic: Topic
): Promise<{ readonly lastPushSeq: string | null } | null> {
  const clock: PushAppliedClock = { now: bag.options.now };
  try {
    return { lastPushSeq: await readLastPushSeq(bag.options.db, topic, clock) };
  } catch (error) {
    warnPush('[push] pushSeq check failed', topic, error);
    return null;
  }
}

async function advanceUnsubscribedPushSeq(
  bag: PushSubscriptions,
  topic: Topic,
  lastPushSeq: string | null,
  payload: Pick<PushMessage, 'pushSeq' | 'coversFromPushSeq'>
): Promise<void> {
  const { pushSeq, coversFromPushSeq: covers } = payload;
  const fetching = bag.pendingTopicPushSeqs.get(topic);
  if (fetching !== undefined) {
    if (
      isContiguousNext(fetching, pushSeq) ||
      (covers !== undefined && isContiguousNext(fetching, covers))
    ) {
      bag.pendingTopicPushSeqs.set(topic, pushSeq);
    }
    return;
  }
  if (
    isContiguousNext(lastPushSeq, pushSeq) ||
    (covers !== undefined && isContiguousNext(lastPushSeq, covers))
  ) {
    await recordPendingPushSeq(bag, topic, pushSeq);
  }
}

async function applyOrQueueRefetch(
  bag: PushSubscriptions,
  topic: Topic,
  payload: OrderedPush,
  reach: Reach
): Promise<ReadonlySet<string>> {
  const { scopes } = reach;
  const shown = beginSyncMeasurement('peer');
  if (await tryApplyInOrder(bag, topic, payload, reach)) {
    shown(true);
    const computed = resultScopesAmong(bag, scopes);
    wakeLists(bag, topic, [...computed]);
    return computed;
  }
  if (await tryApplyAheadOfRefetch(bag, topic, payload, reach)) {
    shown(true);
    return scopes;
  }
  if (!isEverybodysTopic(topic) || !bag.options.runtime.checks.takesTurns())
    bag.pendingPeerShows.set(topic, [
      ...(bag.pendingPeerShows.get(topic) ?? []),
      shown,
    ]);
  wakeRefetch(bag, topic, payload, scopes);
  return scopes;
}

export async function handlePush(
  bag: PushSubscriptions,
  topic: Topic,
  data: unknown
): Promise<void> {
  if (bag.disposed) return;
  const parsed = parsePush(data);
  if (parsed === null || parsed.optimistic === true) return;
  const topicScopes = bag.topicToScopes.get(topic);
  if (topicScopes === undefined) return;
  const payload = inTopicOrder(bag, topic, parsed);
  noteHeard(bag, topic, payload);

  const read = await readLastPushSeqOrWarn(bag, topic);
  if (read === null) return;
  if (isAlreadyApplied(read.lastPushSeq, payload.pushSeq)) {
    await fenceScopesAtPush(bag, topic, payload);
    return;
  }

  const scopes = filterScopesByTables(bag, topicScopes, payload.tables);
  const { fed, lacking } = listsReached(bag, topicScopes, payload, topic);
  if (scopes.size === 0) {
    const { lastPushSeq } = read;
    await advanceUnsubscribedPushSeq(bag, topic, lastPushSeq, payload);
    wakeLists(bag, topic, lacking);
    return;
  }
  const reach = { scopes, fed };
  const woken = await applyOrQueueRefetch(bag, topic, payload, reach);
  const asleep = lacking.filter((scope) => !woken.has(scope));
  wakeLists(bag, topic, asleep);
}

const MOST_ECHO_ROUNDS = 3;

export async function settleEchoes(
  bag: PushSubscriptions,
  saved: OwnSave
): Promise<void> {
  const { getMergeDeps, runtime } = bag.options;
  const { checks } = runtime;
  const { saves } = checks.positions;
  try {
    for (let round = 0; round < MOST_ECHO_ROUNDS; round += 1) {
      const { version } = bag.images;
      const rows = bag.images.since(saved);
      if (getMergeDeps === undefined || Object.keys(rows).length === 0) return;
      await applyRowImages(getMergeDeps(), rows);
      if (bag.images.version !== version) continue;
      checks.positions.repay(rows, saves);
      return;
    }
  } finally {
    checks.checkSoon();
  }
}

function settlePeerShows(
  bag: PushSubscriptions,
  topic: Topic,
  applied: boolean
): void {
  for (const shown of bag.pendingPeerShows.get(topic) ?? []) shown(applied);
  bag.pendingPeerShows.delete(topic);
}

function overlapsSwept(
  topicScopes: Set<string>,
  swept: ReadonlySet<string>
): boolean {
  return [...topicScopes].some((scope) => swept.has(scope));
}

async function recordPendingPushSeq(
  bag: PushSubscriptions,
  topic: Topic,
  pushSeq: string
): Promise<void> {
  try {
    await recordPushApplied(bag.options.db, topic, pushSeq, {
      now: bag.options.now,
    });
  } catch (error) {
    warnPush('[push] recordPushApplied failed', topic, error);
  }
}

function clearCommittedPushSeq(
  bag: PushSubscriptions,
  topic: Topic,
  pushSeq: string
): void {
  if (bag.pendingTopicPushSeqs.get(topic) === pushSeq) {
    bag.pendingTopicPushSeqs.delete(topic);
  }
}

export async function commitPendingPushSeqs(
  bag: PushSubscriptions,
  sweptScopes: readonly string[]
): Promise<void> {
  if (bag.pendingTopicPushSeqs.size === 0) return;
  const swept = new Set(sweptScopes);
  for (const [topic, pushSeq] of [...bag.pendingTopicPushSeqs]) {
    const topicScopes = bag.topicToScopes.get(topic);
    if (topicScopes === undefined) {
      settlePeerShows(bag, topic, false);
      clearCommittedPushSeq(bag, topic, pushSeq);
      continue;
    }
    if (!overlapsSwept(topicScopes, swept)) continue;
    settlePeerShows(bag, topic, true);
    await recordPendingPushSeq(bag, topic, pushSeq);
    clearCommittedPushSeq(bag, topic, pushSeq);
  }
}
