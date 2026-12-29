import type { TopicMap } from '@platform/sync-engine-shared/topic-map';

export const PERMISSIONS_TOPIC_MAP = {
  permissions_rules: {
    topics(row) {
      const owner = row['owner_id'];
      return typeof owner === 'string'
        ? [`user:${owner}`]
        : ['system:client_config'];
    },
    rowImage: { publish: () => false },
  },
  permissions_rule_changes: {
    topics: () => [],
    rowImage: { publish: () => false },
  },
  permissions_quota_ledger: {
    topics(_row, ctx) {
      return [`user:${ctx.actorId}`];
    },
  },
} satisfies TopicMap;
