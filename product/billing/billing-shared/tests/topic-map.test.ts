import { expect, test } from 'bun:test';
import { BILLING_TOPIC_MAP } from '@product/billing-shared/topic-map';

const ctx = {
  actorId: 'actor-1',
  deviceId: 'phone',
  accountId: null,
  isAnon: true,
};

test.each(Object.entries(BILLING_TOPIC_MAP))(
  'a change to %s reaches the account that owns the row, else whoever made it',
  (_table, entry) => {
    expect(entry.topics({ account_id: 'owner-1' }, ctx)).toEqual([
      'user:owner-1',
    ]);
    expect(entry.topics({}, ctx)).toEqual(['user:actor-1']);
  }
);

test('a subscription that belongs to nobody is announced to nobody', () => {
  const { topics } = BILLING_TOPIC_MAP.billing_subscriptions;
  expect(topics({ account_id: '' }, ctx)).toEqual([]);
});

test('payment evidence, closures and feedback never send their contents along', () => {
  const {
    billing_payment_evidence,
    billing_account_closures,
    billing_cancellation_feedback,
  } = BILLING_TOPIC_MAP;
  for (const { rowImage } of [
    billing_payment_evidence,
    billing_account_closures,
    billing_cancellation_feedback,
  ])
    expect(rowImage.publish()).toBe(false);
});
