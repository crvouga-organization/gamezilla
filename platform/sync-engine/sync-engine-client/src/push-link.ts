import type { PubSub, PubSubStatus } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import { mayRead } from '@platform/sync-engine-snapshots-client/query-statements';
import type { TopicPlan } from './attach-push-held-rows';
import type { LiveLink } from './list-checks';
import type { PushSubscriptions } from './push-subscriptions';

function numbersOf(pubsub: PubSub) {
  return pubsub.connection?.()?.positions;
}

function placeLink(bag: PushSubscriptions): void {
  const numbers = numbersOf(bag.pubsub);
  if (numbers !== undefined) bag.options.runtime.checks.place(numbers);
}

function stateOf(bag: PushSubscriptions): 'opening' | 'open' | 'closed' {
  const status = bag.disposed ? 'down' : bag.pubsub.status();
  if (status === 'down') return 'closed';
  return status === 'connected' && bag.isPlanned ? 'open' : 'opening';
}

export function createPushLink(bag: PushSubscriptions): LiveLink {
  return {
    state: () => stateOf(bag),
    covers: (scope) => bag.coveredScopes.has(scope),
    canLook: () => bag.pubsub.look !== undefined,
    look: async (how) => {
      const isAnswered = (await bag.pubsub.look?.(how)) === true;
      const numbers = numbersOf(bag.pubsub);
      if (isAnswered && !bag.disposed && numbers !== undefined)
        bag.options.runtime.checks.seen(numbers);
      return isAnswered;
    },
    returnWithinMs: () => bag.pubsub.connection?.()?.returnWithinMs ?? 0,
  };
}

function onConnected(bag: PushSubscriptions): void {
  const { runtime } = bag.options;
  const connection = bag.pubsub.connection?.() ?? null;
  const isSameLink = connection !== null && connection === bag.connection;
  const lists = isSameLink ? [...bag.awaitingAck] : 'all';
  bag.connection = connection;
  bag.awaitingAck.clear();
  placeLink(bag);
  runtime.checks.linkChanged(lists);
  if (numbersOf(bag.pubsub) !== undefined) return;
  if (lists === 'all') runtime.wakeAll();
  else runtime.wakeScopes(lists);
}

function onStatus(bag: PushSubscriptions, next: PubSubStatus): void {
  if (bag.disposed) return;
  const previous = bag.lastStatus;
  bag.lastStatus = next;
  if (next === previous) return;
  if (next === 'connected') {
    onConnected(bag);
    return;
  }
  const { checks } = bag.options.runtime;
  if (next === 'down') checks.positions.lose();
  checks.linkChanged();
  if (next === 'down' && previous === 'connecting') checks.returnFailed();
}

export function bindStatus(bag: PushSubscriptions, instance: PubSub): void {
  bag.lastStatus = instance.status();
  bag.connection =
    bag.lastStatus === 'connected' ? (instance.connection?.() ?? null) : null;
  bag.awaitingAck.clear();
  bag.unbindStatus = instance.onStatus((next) => onStatus(bag, next));
}

function scopesReading(
  bag: PushSubscriptions,
  tables: ReadonlySet<string>
): readonly string[] {
  const { runtime, queryRegistry } = bag.options;
  return runtime.listActive().flatMap(({ scope, name }) => {
    const query = queryRegistry[name];
    const reads =
      query === undefined || mayRead(query, tables, runtime.sourcesOf(scope));
    return reads ? [scope] : [];
  });
}

function grantsRead(
  bag: PushSubscriptions,
  added: readonly Topic[],
  { grantedBy }: TopicPlan
): readonly string[] {
  const tables = new Set(
    added.flatMap((topic) => [...(grantedBy.get(topic) ?? [])])
  );
  return tables.size === 0 ? [] : scopesReading(bag, tables);
}

export function wakeForAddedTopics(
  bag: PushSubscriptions,
  added: readonly Topic[],
  plan: TopicPlan
): void {
  const { runtime } = bag.options;
  const isConnected = bag.pubsub.status() === 'connected';
  const isOpening = !bag.isPlanned;
  const scopes = new Set(
    added.flatMap((topic) => [...(plan.desired.get(topic) ?? [])])
  );
  if (!isConnected) for (const scope of scopes) bag.awaitingAck.add(scope);
  if (numbersOf(bag.pubsub) !== undefined) {
    if (isConnected) runtime.checks.check([...scopes]);
    return;
  }
  if (isOpening && !isConnected) return;
  const granted = isOpening ? [] : grantsRead(bag, added, plan);
  runtime.wakeScopes([...scopes, ...granted]);
}
