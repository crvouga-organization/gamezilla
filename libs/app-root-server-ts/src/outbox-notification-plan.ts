import { userTopic } from '@libs/sub-shared-ts/sync';
import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import { partitionFanoutRowsByTopic } from '@pkgs/sync-engine-shared-ts/partition-fanout-rows';
import { filterPublishableImages } from '@pkgs/sync-engine-shared-ts/row-image-guard';
import { fanoutRowsWithinCap } from '@pkgs/sync-engine-shared-ts/select-fanout-rows';
import type { QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import { outboxNotificationTopics } from './outbox-notification-topics';

type NotificationArgs = Parameters<typeof outboxNotificationTopics>[0];
type NotificationPlan = {
  readonly topics: readonly Topic[];
  readonly rowsByTopic?: ReadonlyMap<Topic, Record<string, QueryRow[]>>;
};

function serverProbe(entry: Record<string, unknown>): void {
  const fs = (globalThis as any).process?.getBuiltinModule?.('node:fs');
  const stack = (new Error().stack ?? '')
    .split('\n')
    .filter((line) => line.includes('/gamezilla/') && !line.includes('node_modules'))
    .slice(2, 9)
    .map((line) => line.trim().replace(/^.*?\/t3-fix[^/]*\//, ''));
  fs?.appendFileSync('/var/tmp/claude-1000/-home-chris-vouga--t3-worktrees-gamezilla-t3-fix-issue-2511-20261-3463d91a757d578c/04259a8d-1ed5-495e-bce0-6f8ddbf77ad1/scratchpad/server-probe.jsonl', `${JSON.stringify({ ...entry, stack })}\n`);
}

function capturedTopicRows(
  args: NotificationArgs
): Record<string, QueryRow[]> | undefined {
  if (args.topicMap === undefined) return undefined;
  const rows: Record<string, QueryRow[]> = {};
  for (const capture of args.captures) {
    for (const table of capture.tables) {
      if (args.topicMap[table] === undefined) continue;
      const images = capture.images[table];
      if (images === undefined) {
        serverProbe({ kind: 'noimage', table });
        return undefined;
      }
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
