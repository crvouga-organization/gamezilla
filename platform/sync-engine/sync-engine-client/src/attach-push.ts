import type { Topic } from '@platform/pubsub-shared/topic';
import { warnPush } from '@platform/sync-engine-shared/is-pubsub-closed-error';
import { clearRemovedPushApplied } from '@platform/sync-engine-shared/push-applied';
import {
  commitPendingPushSeqs,
  handlePush,
  settleEchoes,
} from './attach-push-handle';
import {
  planTopics,
  type TableTopics,
  type TopicPlan,
} from './attach-push-held-rows';
import { refreshHeldTopics } from './held-topic-program';
import { bindStatus, createPushLink, wakeForAddedTopics } from './push-link';
import type {
  AttachPushOptions,
  PushSubscriptions,
} from './push-subscriptions';
import { createPushSubscriptions } from './push-subscriptions';

function clearTopicState(bag: PushSubscriptions): void {
  for (const unsub of bag.topicUnsubs.values()) unsub();
  bag.topicUnsubs.clear();
  bag.topicToScopes.clear();
  bag.coveredScopes = new Set();
}

function subscribeTopic(bag: PushSubscriptions, topic: Topic): void {
  let tail: Promise<void> = Promise.resolve();
  const unsub = bag.pubsub.subscribe(topic, (data) => {
    tail = tail
      .then(() => handlePush(bag, topic, data))
      .catch((error) => {
        if (!bag.disposed) warnPush('[push] handlePush failed', topic, error);
      });
  });
  bag.topicUnsubs.set(topic, unsub);
}

function remake(bag: PushSubscriptions, { desired, covered }: TopicPlan): void {
  if (bag.disposed) return;
  clearTopicState(bag);
  bag.unbindStatus?.();
  bag.unbindStatus = null;
  try {
    bag.pubsub.close();
  } catch (error) {
    warnPush('[push] pubsub close failed', error);
  }
  bag.pubsub = bag.options.remakePubSub();
  bag.options.onPubSubChanged?.(bag.pubsub);
  bag.coveredScopes = covered;
  bindStatus(bag, bag.pubsub);
  for (const [topic, scopes] of desired) {
    bag.topicToScopes.set(topic, scopes);
    subscribeTopic(bag, topic);
  }
  clearRemovedTopics(bag);
}

function clearRemovedTopics(bag: PushSubscriptions): void {
  void clearRemovedPushApplied(
    bag.options.db,
    new Set(bag.topicUnsubs.keys()),
    {
      now: bag.options.now,
    }
  ).catch((error) => {
    if (!bag.disposed) warnPush('[push] clearRemovedPushApplied failed', error);
  });
}

function syncTopics(bag: PushSubscriptions, plan: TopicPlan): void {
  const { desired, covered, followed } = plan;
  const { checks } = bag.options.runtime;
  const added: Topic[] = [];
  let removed = false;

  for (const [topic, unsubscribe] of bag.topicUnsubs) {
    if (desired.has(topic)) continue;
    unsubscribe();
    removed = true;
    bag.topicUnsubs.delete(topic);
    bag.topicToScopes.delete(topic);
  }

  for (const [topic, scopes] of desired) {
    bag.topicToScopes.set(topic, scopes);
    if (bag.topicUnsubs.has(topic)) continue;
    subscribeTopic(bag, topic);
    added.push(topic);
  }

  bag.coveredScopes = covered;
  checks.positions.follow(followed);
  if (removed || added.length > 0) clearRemovedTopics(bag);
  if (added.length > 0) wakeForAddedTopics(bag, added, plan);
  bag.isPlanned = true;
  checks.linkChanged();
}

function disposePushSubscriptions(bag: PushSubscriptions): void {
  if (bag.disposed) return;
  bag.disposed = true;
  bag.options.runtime.checks.setLink(null);
  bag.options.runtime.setAfterSweep(null);
  clearTopicState(bag);
  bag.unbindStatus?.();
  bag.unbindStatus = null;
  for (const d of bag.disposers) d();
  bag.disposers.length = 0;
}

function bindTopicRefresh(bag: PushSubscriptions): void {
  const { options } = bag;
  let actor: string | undefined;
  let topics: TableTopics = new Map();
  const changed = new Set<string>();
  let pending = false;
  let queued = false;
  let tail = Promise.resolve();

  async function flush() {
    queued = false;
    if (bag.disposed) return;
    const active = options.runtime.listActive();
    for (let attempt = 0; attempt < 2; attempt++) {
      const ctx = options.getChannelsCtx();
      const next = await refreshHeldTopics(bag, active, ctx.actorId, {
        changed:
          options.onTablesChanged && actor === ctx.actorId ? changed : null,
        previous: topics,
      });
      if (bag.disposed || queued || !next) return;
      if (ctx.actorId !== options.getChannelsCtx().actorId) continue;
      syncTopics(bag, planTopics(options, active, ctx, next));
      if (queued) return;
      topics = next;
      actor = ctx.actorId;
      changed.clear();
      pending = false;
      return;
    }
  }

  function schedule() {
    if (bag.disposed || queued) return;
    pending = true;
    queued = true;
    tail = tail.then(flush).catch((error) => {
      if (!bag.disposed)
        warnPush('[push] held-row topic refresh failed', error);
    });
  }

  options.onBindTopicRefresh?.(() => {
    actor = undefined;
    schedule();
  });
  if (options.onTablesChanged) {
    bag.disposers.push(
      options.onTablesChanged((tables) => {
        let refresh = pending && tables.has('sync_engine_mutations');
        for (const table of tables) {
          if (!bag.subscribeTables.has(table)) continue;
          changed.add(table);
          refresh = true;
        }
        if (refresh) schedule();
      })
    );
  }
  bag.disposers.push(options.runtime.onSubscriptionsChange(schedule));
  schedule();
}

export function attachPush(options: AttachPushOptions): () => void {
  const bag = createPushSubscriptions(options);
  options.runtime.setAfterSweep((scopes) => {
    void commitPendingPushSeqs(bag, scopes).catch((error) => {
      if (bag.disposed) return;
      warnPush('[push] commitPendingPushSeqs failed', error);
    });
  });
  options.runtime.checks.setLink(createPushLink(bag));
  options.onBindEchoes?.((saved) => settleEchoes(bag, saved));
  remake(
    bag,
    planTopics(
      options,
      options.runtime.listActive(),
      options.getChannelsCtx(),
      new Map()
    )
  );
  bindTopicRefresh(bag);
  return () => disposePushSubscriptions(bag);
}
