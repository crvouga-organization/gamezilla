import { expect } from 'bun:test';
import {
  subscriptionConfirmation,
  subscriptionGrantsEntitlement,
} from '@platform/payments-shared/precedence';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const DAY = 86_400_000;
const START = Date.UTC(2026, 0, 1);
type Cause = 'canceled' | 'offline' | 'unconfirmed';

function grace(cause: Cause) {
  return (w: HarnessWorld, days: number) => {
    w.memo.set('graceDays', days);
    w.memo.set('graceCause', cause);
  };
}
Given(
  'the grace period is {int} days for a canceled subscription',
  grace('canceled')
);
Given(
  'the grace period is {int} days for a disconnected device',
  grace('offline')
);
Given(
  'the grace period is {int} days for an unreachable payment provider',
  grace('unconfirmed')
);

function checkAt(offset: number) {
  return (w: HarnessWorld) => {
    const cause = w.memo.get('graceCause');
    const days = w.memo.get('graceDays');
    if (typeof days !== 'number' || !cause)
      throw new Error('Missing grace period');
    const moment = {
      confirmedAtMs: cause === 'offline' ? START : null,
      graceMs: days * DAY,
      nowMs: START + 7 * DAY + offset,
    };
    const reading = {
      status: cause === 'canceled' ? ('ended' as const) : ('active' as const),
      periodEndMs: cause === 'offline' ? START + 30 * DAY : START,
      verifiedAtMs: START - DAY,
    };
    w.memo.set('access', subscriptionGrantsEntitlement(reading, moment));
    if (cause === 'unconfirmed')
      w.memo.set('confirmation', subscriptionConfirmation(reading, moment));
  };
}
When('access is checked exactly at the seven-day deadline', checkAt(0));
When(
  'access is checked one millisecond before the seven-day deadline',
  checkAt(-1)
);
When(
  'access is checked one millisecond after the seven-day deadline',
  checkAt(1)
);
Then('the subscription entitlement is {word}', (w, entitlement: string) => {
  expect(['none', 'active']).toContain(entitlement);
  expect(w.memo.get('access')).toBe(entitlement === 'active');
  if (w.memo.has('confirmation'))
    expect(w.memo.get('confirmation')).toBe(
      entitlement === 'active' ? 'stale' : 'unverified'
    );
});
