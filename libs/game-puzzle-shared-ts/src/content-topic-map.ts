import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import type {
  TopicMap,
  TopicMapCtx,
} from '@pkgs/sync-engine-shared-ts/topic-map';
import { ATTEMPT_TOPIC_MAP } from './attempt-topic-map';

export const puzzleContentTopic = 'system:game-puzzle-content' as const;
export const puzzlePlatformContentTopic =
  'system:game-puzzle-platform-content' as const;

function ownerTopics(
  row: Record<string, unknown>,
  ctx: TopicMapCtx
): readonly Topic[] {
  const owner = row['owner_id'];
  const id =
    typeof owner === 'string' && owner.length > 0 ? owner : ctx.actorId;
  return id.length > 0 ? [`user:${id}`] : [];
}

function publicContentTopics(
  row: Record<string, unknown>,
  ctx: TopicMapCtx
): readonly Topic[] {
  return [...ownerTopics(row, ctx), puzzleContentTopic];
}

export const CONTENT_TOPIC_MAP = {
  ...ATTEMPT_TOPIC_MAP,
  puzzle_content_documents: {
    topics: ownerTopics,
    fallbackTopics: (ctx) => [`user:${ctx.actorId}`],
  },
  puzzle_content_publications: {
    topics: publicContentTopics,
    fallbackTopics: (ctx) => [`user:${ctx.actorId}`, puzzleContentTopic],
  },
  puzzle_content_drafts: {
    topics: ownerTopics,
  },
  puzzle_content_revisions: {
    topics: publicContentTopics,
    fallbackTopics: () => [puzzleContentTopic],
  },
  puzzle_content_pack_items: {
    topics: publicContentTopics,
    fallbackTopics: () => [puzzleContentTopic],
  },
} satisfies TopicMap;
