import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { BEHIND_BOOKMARKS } from '@platform/sync-engine-shared/bookmark';
import { warnPush } from '@platform/sync-engine-shared/is-pubsub-closed-error';
import {
  changesTo,
  type TopicChanges,
} from '@platform/sync-engine-shared/owner-changes';
import type { PushMessage, QueryRow } from '@platform/sync-engine-shared/v2';
import { allocateTopicPushSeqs } from './allocate-topic-push-seq';
import type { RaisedNumbers } from './numbered-transaction';
import { readRaisedNumbers } from './topic-positions';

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
  readonly numbers?: RaisedNumbers | 'stored';
  readonly checkpoint?: string;
  readonly publishLater?: (publish: () => Promise<void>) => void;
};

async function numbersOf(
  options: NotifyChannelsOptions
): Promise<RaisedNumbers> {
  if (options.numbers === undefined)
    return allocateTopicPushSeqs(
      options.sql,
      changesTo(options.topics, options.tables),
      options.now
    );
  return options.numbers === 'stored'
    ? readRaisedNumbers(options.sql, options.topics)
    : options.numbers;
}

export async function notifyChannels(
  options: NotifyChannelsOptions
): Promise<void> {
  const label = options.label ?? 'notifyChannels';
  try {
    const pushSeqs = await numbersOf(options);
    const pubsub = options.pubsub;
    if (pubsub === null) return;
    const message = {
      pubsub,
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
    };
    if (options.publishLater === undefined) await publishPushMessages(message);
    else options.publishLater(() => publishPushMessages(message));
  } catch (error: unknown) {
    warnPush(`[pubsub] allocate/publish failed label=${label}`, error);
  }
}

type Rows = Readonly<Record<string, readonly QueryRow[]>>;

function namedTables(
  topicRows: Rows | undefined,
  changed: ReadonlySet<string> | undefined
): readonly string[] | undefined {
  const sent = Object.keys(topicRows ?? {});
  if (sent.length === 0) return undefined;
  const named = new Set([...sent, ...(changed ?? [])]);
  named.delete(BEHIND_BOOKMARKS);
  return [...named].sort();
}

export async function publishPushMessages(options: {
  readonly pubsub: PubSub;
  readonly pushSeqs: ReadonlyMap<Topic, string>;
  readonly tables?: readonly string[];
  readonly tablesByTopic?: TopicChanges;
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
    const changed = options.tablesByTopic?.get(topic);
    const tables = namedTables(topicRows, changed) ?? options.tables;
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
