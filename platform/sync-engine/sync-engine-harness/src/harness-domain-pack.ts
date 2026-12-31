import type { PubSub } from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { LocalDomainSchema } from '@platform/sync-engine-client/local-schema-migrate';
import type { ResultRunnerRegistry } from '@platform/sync-engine-results-shared/result-runner';
import type { MutationRegistry } from '@platform/sync-engine-shared/mutations-types';
import type {
  QueryChannelsCtx,
  QueryRegistry,
} from '@platform/sync-engine-shared/queries-types';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import type { InvariantViolation } from './invariant-tracker';
import type { StorageChange } from './storage-faults';

export type HarnessSessionQuery = {
  readonly name: string;
  readonly params: Record<string, unknown>;
};

export type HarnessPushChannels = {
  readonly getChannelsCtx: () => QueryChannelsCtx;
  readonly onBindTopicRefresh: (refresh: () => void) => void;
};

export type HarnessDomainPack = {
  readonly localSchema: LocalDomainSchema;
  readonly mutationRegistry: MutationRegistry;
  readonly queryRegistry: QueryRegistry;
  readonly queryRunners?: ResultRunnerRegistry;
  readonly sessionQuery: HarnessSessionQuery;
  readonly alsoOpen?: readonly HarnessSessionQuery[];
  readonly checkAllInSync: (args: {
    readonly clients: readonly {
      readonly label: string;
      readonly db: SqlClient;
    }[];
    readonly serverDb: SqlClient;
  }) => Promise<InvariantViolation | null>;
  readonly createPushChannels?: (args: {
    readonly db: SqlClient;
    readonly actorId: string;
  }) => HarnessPushChannels;
  readonly topicMap?: TopicMap;
  readonly defaultEntryChannel?: (
    params: unknown,
    ctx: QueryChannelsCtx
  ) => readonly Topic[];
  readonly tamperDomainRow?: StorageChange;
  readonly fuzzDropTopic?: Topic;
  readonly announceThrough?: (channel: PubSub) => PubSub;
};

export function serverChannel(
  { announceThrough }: HarnessDomainPack,
  channel: PubSub
): PubSub {
  return announceThrough?.(channel) ?? channel;
}

export function emptyHarnessPushChannels(actorId: string): HarnessPushChannels {
  return {
    getChannelsCtx: () => ({
      actorId,
    }),
    onBindTopicRefresh: () => undefined,
  };
}
