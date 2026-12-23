import type { TopicMap } from '@pkgs/sync-engine-shared-ts/topic-map';

function ownerTopic(
  row: Readonly<Record<string, unknown>>,
  ctx: { readonly actorId: string }
): string[] {
  const raw = row['owner_id'] ?? ctx.actorId;
  const ownerId =
    typeof raw === 'string' || typeof raw === 'number' ? raw : ctx.actorId;
  return [`user:${ownerId}`];
}

export const ACCOUNT_PRIVACY_TOPIC_MAP = {
  profile_legal_preservations: {
    topics: ownerTopic,
    fallbackTopics(ctx) {
      return [`user:${ctx.actorId}`];
    },
    rowImage: { publish: () => false },
  },
  profile_deletion_receipts: {
    topics: ownerTopic,
    fallbackTopics(ctx) {
      return [`user:${ctx.actorId}`];
    },
    rowImage: { publish: () => false },
  },
  profile_account_privacy: {
    topics: ownerTopic,
    fallbackTopics(ctx) {
      return [`user:${ctx.actorId}`];
    },
    rowImage: { publish: () => false },
  },
} satisfies TopicMap;
