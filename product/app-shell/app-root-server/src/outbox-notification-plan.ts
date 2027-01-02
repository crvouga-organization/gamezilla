import type { Topic } from '@platform/pubsub-shared/topic';
import { BEHIND_BOOKMARKS } from '@platform/sync-engine-shared/bookmark';
import {
  changesTo,
  type TopicChanges,
} from '@platform/sync-engine-shared/owner-changes';
import { partitionFanoutRowsByTopic } from '@platform/sync-engine-shared/partition-fanout-rows';
import { projectPublishableImages } from '@platform/sync-engine-shared/row-image-guard';
import { fanoutRowsWithinCap } from '@platform/sync-engine-shared/select-fanout-rows';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { userTopic } from '@product/app-module-shared/sync';
import { outboxNotificationTopics } from './outbox-notification-topics';

type NotificationArgs = Parameters<typeof outboxNotificationTopics>[0];
type NotificationPlan = {
  readonly changes: TopicChanges;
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
    const projected = projectPublishableImages(
      topicRows,
      args.topicMap,
      args.ctx
    );
    if (projected !== null && fanoutRowsWithinCap(projected)) {
      publishable.set(topic, projected);
    }
  }
  return publishable;
}

function reachesBehindBookmarks(
  args: Pick<NotificationArgs, 'topicMap'>,
  rows: Readonly<Record<string, readonly QueryRow[]>>
): boolean {
  return Object.entries(rows).some(([table, images]) =>
    images.some(
      (row) => args.topicMap?.[table]?.reachesBehindBookmarks?.(row) === true
    )
  );
}

function mayReachBehindBookmarks(args: NotificationArgs): boolean {
  return [...capturedTables(args)].some(
    (table) => args.topicMap?.[table]?.reachesBehindBookmarks !== undefined
  );
}

function capturedTables(args: NotificationArgs): ReadonlySet<string> {
  return new Set(
    args.captures
      .flatMap(({ tables }) => tables)
      .filter((table) => args.topicMap?.[table] !== undefined)
  );
}

export async function outboxNotificationPlan(
  args: NotificationArgs
): Promise<NotificationPlan> {
  const captured = capturedTables(args);
  const rows = capturedTopicRows(args);
  if (rows === undefined || args.topicMap === undefined)
    return {
      changes: changesTo(await outboxNotificationTopics(args), [
        ...captured,
        ...(mayReachBehindBookmarks(args) ? [BEHIND_BOOKMARKS] : []),
      ]),
    };
  const partitioned = await partitionFanoutRowsByTopic({
    topicMap: args.topicMap,
    ctx: args.ctx,
    rows,
    db: args.db,
  });
  const rowsByTopic = filterPublishableTopics(partitioned, args);
  const changes = new Map<Topic, ReadonlySet<string>>();
  for (const [topic, topicRows] of partitioned) {
    const changed = captured.intersection(new Set(Object.keys(topicRows)));
    if (reachesBehindBookmarks(args, topicRows)) changed.add(BEHIND_BOOKMARKS);
    changes.set(topic, changed);
  }
  for (const id of args.notifyUserIds)
    if (id.length > 0) changes.set(userTopic(id), captured);
  return {
    changes,
    ...(rowsByTopic.size > 0 ? { rowsByTopic } : {}),
  };
}
