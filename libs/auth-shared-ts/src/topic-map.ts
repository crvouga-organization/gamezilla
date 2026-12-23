import type { TopicMap } from '@pkgs/sync-engine-shared-ts/topic-map';

function topicId(value: unknown, fallback: string): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value)
    : fallback;
}

export const AUTH_TOPIC_MAP = {
  auth_users: {
    topics(row, ctx) {
      return [`user:${topicId(row['id'], ctx.actorId)}`];
    },
  },
  auth_devices: {
    topics(_row, ctx) {
      return [`user:${ctx.actorId}`];
    },
  },
  auth_account_devices: {
    topics(row, ctx) {
      return [`user:${topicId(row['user_id'], ctx.actorId)}`];
    },
  },
  auth_external_accounts: {
    topics(_row, ctx) {
      return [`user:${ctx.actorId}`];
    },
  },
} satisfies TopicMap;
