import type { Topic } from '@pkgs/pubsub-root-shared-ts/topic';
import type { TopicMap } from '@pkgs/sync-engine-shared-ts/topic-map';

function accountIdOf(raw: unknown, fallback: string): string {
  const value = raw ?? fallback;
  if (typeof value === 'string') return value;
  if (
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    typeof value === 'boolean'
  ) {
    return String(value);
  }
  return '';
}

export const BILLING_TOPIC_MAP = {
  billing_cancellation_feedback: {
    topics(row, ctx) {
      return [`user:${accountIdOf(row['account_id'], ctx.actorId)}`];
    },
    rowImage: { publish: () => false },
  },
  billing_account_closures: {
    topics(row, ctx) {
      return [`user:${accountIdOf(row['account_id'], ctx.actorId)}`];
    },
    rowImage: { publish: () => false },
  },
  billing_payment_evidence: {
    topics(row, ctx) {
      return [`user:${accountIdOf(row['account_id'], ctx.actorId)}`];
    },
    rowImage: { publish: () => false },
  },
  billing_subscriptions: {
    topics(row, ctx): Topic[] {
      const account = accountIdOf(row['account_id'], ctx.actorId);
      return account.length > 0 ? [`user:${account}`] : [];
    },
  },
} satisfies TopicMap;
