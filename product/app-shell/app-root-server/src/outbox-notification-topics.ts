import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  type TopicMap,
  type TopicMapCtx,
  topicsFromWriteCapture,
} from '@platform/sync-engine-shared/topic-map';
import type { WriteCaptureSnapshot } from '@platform/sync-engine-shared/write-capture';
import { userTopic } from '@product/app-module-shared/sync';

export async function outboxNotificationTopics(args: {
  topicMap: TopicMap | undefined;
  captures: readonly WriteCaptureSnapshot[];
  notifyUserIds: readonly string[];
  db: SqlClient;
  ctx: TopicMapCtx;
}): Promise<Topic[]> {
  const topics = new Set<Topic>(
    args.notifyUserIds.filter((id) => id.length > 0).map(userTopic)
  );
  if (args.topicMap === undefined) return [...topics];
  for (const capture of args.captures) {
    const derived = await topicsFromWriteCapture({
      topicMap: args.topicMap,
      capture,
      db: args.db,
      ctx: args.ctx,
    });
    for (const topic of derived) topics.add(topic);
  }
  return [...topics].sort();
}
