import type { Topic } from '@platform/pubsub-shared/topic';
import { partitionFanoutRowsByTopic } from '@platform/sync-engine-shared/partition-fanout-rows';
import { filterPublishableImages } from '@platform/sync-engine-shared/row-image-guard';
import { fanoutRowsWithinCap } from '@platform/sync-engine-shared/select-fanout-rows';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { userTopic } from '@product/app-module-shared/sync';
import { outboxNotificationTopics } from './outbox-notification-topics';

type NotificationArgs = Parameters<typeof outboxNotificationTopics>[0];
type NotificationPlan = {
  readonly topics: readonly Topic[];
  readonly rowsByTopic?: ReadonlyMap<Topic, Record<string, QueryRow[]>>;
};

function capturedTopicRows(
  args: NotificationArgs
): Record<string, QueryRow[]> | undefined {
  if (args.topicMap === undefined) return undefined;
  const rows: Record<string, QueryRow[]> = {};
  for (const capture of args.captures) {
    for (const table of capture.tables) {
      if (args.topicMap[table] === undefined) continue;
      const images = capture.images[table];
      if (images === undefined) return undefined;
      const byId = new Map(
        (rows[table] ?? []).map((row) => [String(row['id']), row])
      );
      for (const image of images) byId.set(String(image['id']), image);
      rows[table] = [...byId.values()];
    }
  }
  return fanoutRowsWithinCap(rows) ? rows : undefined;
}

function filterPublishableTopics(
  partitioned: ReadonlyMap<Topic, Record<string, QueryRow[]>>,
  args: Pick<NotificationArgs, 'topicMap' | 'ctx'>
): Map<Topic, Record<string, QueryRow[]>> {
  const publishable = new Map<Topic, Record<string, QueryRow[]>>();
  for (const [topic, topicRows] of partitioned) {
    if (
      fanoutRowsWithinCap(topicRows) &&
      filterPublishableImages(topicRows, args.topicMap, args.ctx) === topicRows
    )
      publishable.set(topic, topicRows);
  }
  return publishable;
}

export async function outboxNotificationPlan(
  args: NotificationArgs
): Promise<NotificationPlan> {
  const rows = capturedTopicRows(args);
  if (rows === undefined || args.topicMap === undefined)
    return { topics: await outboxNotificationTopics(args) };
  const partitioned = await partitionFanoutRowsByTopic({
    topicMap: args.topicMap,
    ctx: args.ctx,
    rows,
    db: args.db,
  });
  const rowsByTopic = filterPublishableTopics(partitioned, args);
  const topics = new Set<Topic>(
    args.notifyUserIds.filter((id) => id.length > 0).map(userTopic)
  );
  for (const topic of partitioned.keys()) topics.add(topic);
  return {
    topics: [...topics].sort(),
    ...(rowsByTopic.size > 0 ? { rowsByTopic } : {}),
  };
}
