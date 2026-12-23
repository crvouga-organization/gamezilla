import sql from '@platform/sql-shared/sql';
import { defineQuery } from '@platform/sync-engine-shared/define-query';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';

export const myLiveWatches = defineQuery({
  name: 'myLiveWatches',
  async run(ctx) {
    return {
      population_live_watches: await ctx.db.query(sql`
        SELECT id, account_id, device_id, watched_until, created_at, updated_at, deleted_at
        FROM population_live_watches WHERE account_id = ${ctx.env.actorId} ORDER BY id
      `),
    };
  },
});

export const OBSERVATORY_TOPIC_MAP = {
  population_live_watches: {
    topics(row, ctx) {
      return [`user:${String(row['account_id'] ?? ctx.actorId)}`];
    },
    fallbackTopics(ctx) {
      return [`user:${ctx.actorId}`];
    },
    rowImage: { publish: () => false },
  },
} satisfies TopicMap;
