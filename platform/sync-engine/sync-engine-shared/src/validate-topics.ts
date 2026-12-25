import type { Topic } from '@platform/pubsub-shared/topic';
import { assertValidTopic } from '@platform/pubsub-shared/topic';
import type { QueryChannelsCtx, QueryContract } from './queries-types';

const SENTINEL_CHANNELS_CTX: QueryChannelsCtx = {
  actorId: 'actor_x',
};

function assertTopics(label: string, topics: readonly Topic[]): void {
  for (const topic of topics) {
    try {
      assertValidTopic(topic);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${label}: ${message}`);
    }
  }
}

export function validateQueryChannels(q: QueryContract): void {
  if (q.entryChannel === undefined || q.entryChannel === false) return;
  const entryChannel = q.entryChannel;
  const params = q.sampleParams ?? {};
  assertTopics(
    `Query ${q.name} entryChannel`,
    entryChannel(params, SENTINEL_CHANNELS_CTX)
  );
}
