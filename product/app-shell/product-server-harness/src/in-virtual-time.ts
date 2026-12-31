import { assert } from '@platform/assert-shared/singleton';
import { withoutCryptoThreads } from '@platform/storage-and-pubsub-scenarios-harness/crypto-without-threads';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import type { Session } from '@platform/test-runtime-shared/runtime-types';

const MOST_TURNS = 12;
const LONGEST_WAIT_MS = 10 * 60_000;

export async function inVirtualTime<T>(
  { scheduler }: Session,
  work: () => Promise<T>
): Promise<T> {
  return withoutCryptoThreads(async () => {
    const state = { over: false };
    const settled = Promise.allSettled([work()]).then(([outcome]) => {
      state.over = true;
      return outcome;
    });
    const settles = async (): Promise<boolean> => {
      for (let turn = 0; turn < MOST_TURNS && !state.over; turn += 1)
        await waitQuiescence();
      return state.over;
    };
    const inTime =
      (await settles()) ||
      (await scheduler.underlying.runUntil(settles, {
        maxVirtualMs: LONGEST_WAIT_MS,
      }));
    assert.ok(inTime, 'the server never finishes this work');
    const outcome = await settled;
    if (outcome.status === 'rejected') throw outcome.reason;
    return outcome.value;
  });
}
