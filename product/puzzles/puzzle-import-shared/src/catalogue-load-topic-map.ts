import { puzzleManagementAudience } from '@product/permissions-shared/puzzle-management-audience';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';

export const CATALOGUE_LOAD_TOPIC_MAP = {
  chess_puzzle_load: {
    async topics(row, ctx, db) {
      if (db === undefined)
        return [`user:${String(row['requested_by'] ?? ctx.actorId)}`];
      return (await puzzleManagementAudience(db)).map((id) => `user:${id}`);
    },
  },
} satisfies TopicMap;
