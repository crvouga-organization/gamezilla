import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { BEHIND_BOOKMARKS } from '@platform/sync-engine-shared/bookmark';
import { warnPush } from '@platform/sync-engine-shared/is-pubsub-closed-error';
import {
  changesTo,
  type TopicChanges,
} from '@platform/sync-engine-shared/owner-changes';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import type { PushMessage, QueryRow } from '@platform/sync-engine-shared/v2';
import {
  allocateTopicPushSeqs,
  numbersTold,
  type UntoldNumbers,
} from './allocate-topic-push-seq';
import type { RaisedNumbers } from './numbered-transaction';
import { topicsOfRepeatedSaves } from './prepare-mutation-push';
import { readRaisedNumbers, readTopicPositions } from './topic-positions';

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

async function numbersSoFar(
  db: SqlClient,
  topics: readonly Topic[]
): Promise<RaisedNumbers> {
  if (topics.length === 0) return new Map();
  const positions = await readTopicPositions(db, topics);
  return new Map(
    topics.flatMap((topic) => {
      const position = positions[topic] ?? '0';
      return position === '0' ? [] : [[topic, position] as const];
    })
  );
}

async function numbersOf({
  sql,
  topics,
  tables,
  now,
  numbers,
}: NotifyChannelsOptions): Promise<RaisedNumbers> {
  if (numbers === undefined)
    return allocateTopicPushSeqs(sql, changesTo(topics, tables), now);
  if (numbers === 'stored') return readRaisedNumbers(sql, topics);
  const unchanged = topics.filter((topic) => !numbers.has(topic));
  return new Map([...numbers, ...(await numbersSoFar(sql, unchanged))]);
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
  const { pubsub } = options;
  if (messages.length > 1 && pubsub.publishBatch !== undefined) {
    const isSent = await sendOrTryAgain(
      async () => pubsub.publishBatch?.(messages),
      `publishBatch failed label=${label}`
    );
    if (isSent) numbersTold(options.pushSeqs);
    return;
  }
  await Promise.all(
    messages.map(async ({ topic, data }) => {
      const isSent = await sendOrTryAgain(
        async () => pubsub.publish(topic, data),
        `publish failed topic=${topic} label=${label}`
      );
      if (isSent) numbersTold(new Map([[topic, data.pushSeq]]));
    })
  );
}

async function sendOrTryAgain(
  send: () => Promise<void>,
  failed: string
): Promise<boolean> {
  try {
    await send();
    return true;
  } catch (error: unknown) {
    warnPush(`[pubsub] ${failed}, trying again`, error);
  }
  try {
    await send();
    return true;
  } catch (error: unknown) {
    warnPush(`[pubsub] ${failed}`, error);
    return false;
  }
}

export async function tellUntoldNumbers(options: {
  readonly untold: UntoldNumbers;
  readonly pubsub: PubSub | null;
  readonly db: SqlClient;
  readonly openFreshSqlClient?: (() => Promise<SqlClient>) | undefined;
}): Promise<void> {
  const { untold, pubsub, db, openFreshSqlClient } = options;
  const topics = untold.topics();
  if (topics.length === 0 || pubsub === null) return;
  const tellOver = async (connection: SqlClient): Promise<void> => {
    const positions = await readTopicPositions(connection, topics);
    const pushSeqs = untold.storedAmong(positions);
    await publishPushMessages({ pubsub, pushSeqs, label: 'untold numbers' });
  };
  try {
    await tellOver(db).catch(async (error: unknown) => {
      if (openFreshSqlClient === undefined) throw error;
      const fresh = await openFreshSqlClient();
      try {
        await tellOver(fresh);
      } finally {
        await fresh.disconnect().catch(() => undefined);
      }
    });
  } catch (error: unknown) {
    warnPush('[pubsub] a change was announced to nobody', error);
  }
}

export async function announceAgain(
  options: {
    readonly pubsub?: PubSub;
    readonly topicMap?: TopicMap;
    readonly nextCheckpoint: () => string;
  },
  repeated: Omit<Parameters<typeof topicsOfRepeatedSaves>[0], 'topicMap'>
): Promise<void> {
  const { pubsub, topicMap, nextCheckpoint } = options;
  if (repeated.saves.length === 0) return;
  if (pubsub === undefined || topicMap === undefined) return;
  try {
    const topics = await topicsOfRepeatedSaves({ ...repeated, topicMap });
    await publishPushMessages({
      pubsub,
      pushSeqs: await numbersSoFar(repeated.db, topics),
      checkpoint: nextCheckpoint(),
      label: 'repeated save',
    });
  } catch (error: unknown) {
    warnPush('[pubsub] a repeated save was not announced again', error);
  }
}
