import type { PubSub } from '@pkgs/pubsub-root-shared-ts/interface';
import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import { warnPush } from '@pkgs/sync-engine-shared-ts/is-pubsub-closed-error';
import type { PushMessage, QueryRow } from '@pkgs/sync-engine-shared-ts/v2';
import { allocateTopicPushSeqs } from './allocate-topic-push-seq';

export type NotifyChannelsOptions = {
  readonly pubsub: PubSub | null;
  readonly sql: SqlClient;
  readonly topics: readonly Topic[];
  readonly tables?: readonly string[];
  readonly rows?: Readonly<Record<string, readonly QueryRow[]>>;
  readonly rowsByTopic?: ReadonlyMap<
    Topic,
    Readonly<Record<string, readonly QueryRow[]>>
  >;
  readonly label?: string;
  readonly now: () => number;
  readonly checkpoint?: string;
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

export async function notifyChannels(
  options: NotifyChannelsOptions
): Promise<void> {
  const label = options.label ?? 'notifyChannels';
  try {
    const pushSeqs = await allocateTopicPushSeqs(
      options.sql,
      options.topics,
      options.now
    );
    if (options.pubsub === null) return;
    await publishPushMessages({
      pubsub: options.pubsub,
      pushSeqs,
      ...(options.tables !== undefined ? { tables: options.tables } : {}),
      ...(options.rows !== undefined ? { rows: options.rows } : {}),
      ...(options.rowsByTopic === undefined
        ? {}
        : { rowsByTopic: options.rowsByTopic }),
      ...(options.checkpoint === undefined
        ? {}
        : { checkpoint: options.checkpoint }),
      label,
    });
  } catch (error: unknown) {
    warnPush(`[pubsub] allocate/publish failed label=${label}`, error);
  }
}

export async function publishPushMessages(options: {
  readonly pubsub: PubSub;
  readonly pushSeqs: ReadonlyMap<Topic, string>;
  readonly tables?: readonly string[];
  readonly rows?: Readonly<Record<string, readonly QueryRow[]>>;
  readonly rowsByTopic?: ReadonlyMap<
    Topic,
    Readonly<Record<string, readonly QueryRow[]>>
  >;
  readonly checkpoint?: string;
  readonly label?: string;
}): Promise<void> {
  const label = options.label ?? 'publishPushMessages';
  const messages = [...options.pushSeqs].map(([topic, pushSeq]) => {
    const topicRows = options.rowsByTopic?.get(topic) ?? options.rows;
    const tables =
      topicRows !== undefined && Object.keys(topicRows).length > 0
        ? Object.keys(topicRows).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
        : options.tables;
    const payload: PushMessage = {
      pushSeq,
      ...(tables !== undefined && tables.length > 0 ? { tables } : {}),
      ...(topicRows !== undefined && Object.keys(topicRows).length > 0
        ? { rows: topicRows }
        : {}),
      ...(options.checkpoint !== undefined
        ? { checkpoint: options.checkpoint }
        : {}),
    };
    return { topic, data: payload };
  });
  if (messages.length === 0) return;
  for (const message of messages) {
    if (message.data.rows !== undefined) continue;
    serverProbe({
      kind: 'rowless',
      label,
      topic: message.topic.split(':')[0],
      tables: message.data.tables ?? null,
    });
    break;
  }
  if (messages.length > 1 && options.pubsub.publishBatch !== undefined) {
    try {
      await options.pubsub.publishBatch(messages);
      return;
    } catch (error: unknown) {
      warnPush(`[pubsub] publishBatch failed label=${label}`, error);
      return;
    }
  }
  await Promise.all(
    messages.map(async ({ topic, data }) => {
      try {
        await options.pubsub.publish(topic, data);
      } catch (error: unknown) {
        warnPush(
          `[pubsub] publish failed topic=${topic} label=${label}`,
          error
        );
      }
    })
  );
}
