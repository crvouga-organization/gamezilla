import type { Topic } from '@platform/pubsub-shared/topic';
import type { TopicMap } from '@platform/sync-engine-shared/topic-map';

export const BILLING_TOPIC_MAP = {
  billing_cancellation_feedback: {
    topics(row, ctx) {
      return [`user:${String(row['account_id'] ?? ctx.actorId)}`];
    },
    rowImage: { publish: () => false },
  },
  billing_account_closures: {
    topics(row, ctx) {
      return [`user:${String(row['account_id'] ?? ctx.actorId)}`];
    },
    rowImage: { publish: () => false },
  },
  billing_payment_evidence: {
    topics(row, ctx) {
      return [`user:${String(row['account_id'] ?? ctx.actorId)}`];
    },
    rowImage: { publish: () => false },
  },
  billing_subscriptions: {
    topics(row, ctx): Topic[] {
      const account = String(row['account_id'] ?? ctx.actorId);
      return account.length > 0 ? [`user:${account}`] : [];
    },
  },
} satisfies TopicMap;
