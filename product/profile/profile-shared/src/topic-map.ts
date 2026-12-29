import type { TopicMap } from '@platform/sync-engine-shared/topic-map';

function usernameNonEmpty(row: Record<string, unknown>): boolean {
  const username = row['username'];
  return typeof username === 'string' && username.length > 0;
}

function ownerTopic(
  row: Record<string, unknown>,
  column: string,
  fallbackId: string
): readonly string[] {
  const value = row[column];
  const id = typeof value === 'string' && value.length > 0 ? value : fallbackId;
  return [`user:${id}`];
}

export const PROFILE_TOPIC_MAP = {
  profile: {
    topics(row, ctx) {
      const id = String(row['id'] ?? ctx.actorId);
      return [`user:${id}`];
    },
    subscribeTopics(row, ctx) {
      const id = String(row['id'] ?? ctx.actorId);
      return [`user:${id}`];
    },
    fallbackTopics(ctx) {
      return [`user:${ctx.actorId}`];
    },
    rowImage: {
      publish(row) {
        return usernameNonEmpty(row);
      },
    },
    reachesBehindBookmarks: (row) => row['deleted_at'] != null,
  },
  profile_details: {
    topics(row, ctx) {
      return ownerTopic(row, 'owner_id', ctx.actorId);
    },
    subscribeTopics(row, ctx) {
      return ownerTopic(row, 'owner_id', ctx.actorId);
    },
    fallbackTopics(ctx) {
      return [`user:${ctx.actorId}`];
    },
  },
  profile_privacy_settings: {
    topics(row, ctx) {
      return ownerTopic(row, 'owner_id', ctx.actorId);
    },
    subscribeTopics(row, ctx) {
      return ownerTopic(row, 'owner_id', ctx.actorId);
    },
    fallbackTopics(ctx) {
      return [`user:${ctx.actorId}`];
    },
  },
  profile_activity_posts: {
    topics(row, ctx) {
      return ownerTopic(row, 'author_id', ctx.actorId);
    },
    subscribeTopics(row, ctx) {
      return ownerTopic(row, 'author_id', ctx.actorId);
    },
    fallbackTopics(ctx) {
      return [`user:${ctx.actorId}`];
    },
  },
  profile_activity_reactions: {
    topics(row, ctx) {
      return ownerTopic(row, 'target_owner_id', ctx.actorId);
    },
    subscribeTopics(row, ctx) {
      return ownerTopic(row, 'target_owner_id', ctx.actorId);
    },
    fallbackTopics(ctx) {
      return [`user:${ctx.actorId}`];
    },
  },
} satisfies TopicMap;
