import type { InMemoryBus } from '@platform/pubsub-shared/in-memory';
import type {
  ProductHarnessPubSubNode,
  ProductHarnessRoomNode,
} from '@platform/test-console-shared/ports';
import type { createProductHarnessLogBuffer } from '@platform/test-console-shared/product-harness-log-buffer';
import type { HarnessRoomNode } from '@product/test-world-harness/composition';

export function makeProductHarnessRoomNode(
  topic: string,
  roomNode: HarnessRoomNode,
  logs: ReturnType<typeof createProductHarnessLogBuffer>
): ProductHarnessRoomNode {
  return {
    id: topic,
    address: `room:${topic}`,
    logs,
    inspect() {
      const snap = roomNode.inspect(topic);
      if (snap === null) return null;
      return {
        topic: snap.topic,
        committedState: snap.committedState,
        roster: snap.roster,
        lastSeq: snap.storage?.lastSeq ?? 0,
        entries: snap.storage?.entries ?? [],
        dedupSize: snap.storage?.dedupSize ?? 0,
      };
    },
  };
}

export function makeProductHarnessPubSubNode(
  bus: InMemoryBus,
  logs: ReturnType<typeof createProductHarnessLogBuffer>
): ProductHarnessPubSubNode {
  return {
    id: 'events',
    address: 'events',
    logs,
    listTopicStats() {
      const byTopic = new Map<
        string,
        { subscriberCount: number; instanceCount: number }
      >();
      for (const instance of bus.listInstances()) {
        for (const row of instance.topicStatsForTest()) {
          const cur = byTopic.get(row.topic) ?? {
            subscriberCount: 0,
            instanceCount: 0,
          };
          cur.subscriberCount += row.subscriberCount;
          cur.instanceCount += 1;
          byTopic.set(row.topic, cur);
        }
      }
      return [...byTopic.entries()].map(([topic, stats]) => ({
        topic,
        subscriberCount: stats.subscriberCount,
        instanceCount: stats.instanceCount,
      }));
    },
  };
}
