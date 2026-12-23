import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import type {
  TopicMap,
  TopicMapCtx,
} from '@pkgs/sync-engine-shared-ts/topic-map';

function ownerTopics(
  row: Record<string, unknown>,
  ctx: TopicMapCtx
): readonly Topic[] {
  const owner = row['owner_id'];
  const id =
    typeof owner === 'string' && owner.length > 0 ? owner : ctx.actorId;
  return id.length > 0 ? [`user:${id}`] : [];
}

export const ATTEMPT_TOPIC_MAP = {
  puzzle_content_attempts: {
    topics: ownerTopics,
  },
  puzzle_content_positions: {
    topics: ownerTopics,
  },
  puzzle_content_completions: {
    topics: ownerTopics,
  },
  puzzle_content_daily_results: {
    topics: ownerTopics,
  },
} satisfies TopicMap;
