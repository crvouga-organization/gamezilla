import { createMessageNamespace } from '@platform/message-shared/message';
import { isOutboxRecurringSlot } from '@platform/outbox-shared/recurring';
import { PREVIOUS_SUBSCRIPTION_KEY } from './durable-billing-ids';

const MINUTE_MS = 60_000;

export const SUBSCRIPTION_DISCOVERY_EVERY_MS = 5 * MINUTE_MS;

export const SUBSCRIPTION_FULL_SCAN_INTERVAL_MS = 10 * MINUTE_MS;

export const SUBSCRIPTION_DISCOVERY_PAGE_SIZE = 100;

export const SUBSCRIPTION_DISCOVERY_PAGES_PER_RUN = 10;

export const CLOSED_CUSTOMERS_CHECKED_PER_RUN = 25;

const SUBSCRIPTION_DISCOVERY_BACKOFF_MS: readonly number[] = [
  MINUTE_MS,
  2 * MINUTE_MS,
  5 * MINUTE_MS,
  10 * MINUTE_MS,
];

export function subscriptionDiscoveryBackoffMs(failures: number): number {
  const steps = SUBSCRIPTION_DISCOVERY_BACKOFF_MS;
  return steps[Math.min(Math.max(failures, 1), steps.length) - 1] ?? MINUTE_MS;
}

export const subscriptionDiscoveryDue = createMessageNamespace(
  'billing',
  PREVIOUS_SUBSCRIPTION_KEY
)('discovery-due', isOutboxRecurringSlot);
