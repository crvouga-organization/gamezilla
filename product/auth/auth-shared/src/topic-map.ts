import type {
  TopicMap,
  TopicMapCtx,
} from '@platform/sync-engine-shared/topic-map';
import type { QueryRow } from '@platform/sync-engine-shared/v2';

function personOf(row: QueryRow, ctx: TopicMapCtx): readonly string[] {
  return [`user:${String(row['user_id'] ?? ctx.actorId)}`];
}

export const AUTH_TOPIC_MAP = {
  auth_users: {
    topics(row, ctx) {
      return [`user:${String(row['id'] ?? ctx.actorId)}`];
    },
  },
  auth_devices: { topics: personOf },
  auth_account_devices: { topics: personOf },
  auth_external_accounts: { topics: personOf },
} satisfies TopicMap;
