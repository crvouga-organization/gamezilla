import type { Topic } from '@platform/pubsub-shared/topic';
import type {
  TopicMap,
  TopicMapCtx,
} from '@platform/sync-engine-shared/topic-map';
import { ATTEMPT_TOPIC_MAP } from './attempt-topic-map';

export const puzzleContentTopic = 'system:game-puzzle-content' as const;
export const puzzleBuiltInContentTopic =
  'system:game-puzzle-platform-content' as const;
export const puzzleAuthorsLeftTopic =
  'system:game-puzzle-authors-left' as const;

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

function revisionTopics(
  row: Record<string, unknown>,
  ctx: TopicMapCtx
): readonly Topic[] {
  const topics = publicContentTopics(row, ctx);
  return row['deleted_at'] == null
    ? topics
    : [...topics, puzzleAuthorsLeftTopic];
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
    topics: revisionTopics,
    fallbackTopics: () => [puzzleContentTopic],
  },
  puzzle_content_pack_items: {
    topics: publicContentTopics,
    fallbackTopics: () => [puzzleContentTopic],
  },
} satisfies TopicMap;
