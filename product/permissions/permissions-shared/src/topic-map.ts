import type { TopicMap } from '@platform/sync-engine-shared/topic-map';

export const PERMISSIONS_TOPIC_MAP = {
  permissions_quota_ledger: {
    topics(_row, ctx) {
      return [`user:${ctx.actorId}`];
    },
  },
} satisfies TopicMap;
