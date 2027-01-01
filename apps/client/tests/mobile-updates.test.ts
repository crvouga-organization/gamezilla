import { expect, test } from 'bun:test';
import { watchMobileUpdates } from '../src/load-platform-ports';

test('active installs check every minute, recover from a failed check and stop on disposal', async () => {
  let tick: (() => void) | undefined;
  let active = false;
  let calls = 0;
  const stop = watchMobileUpdates(
    {
      setInterval(run, ms) {
        expect(ms).toBe(60_000);
        tick = run;
        return 1;
      },
      clearInterval(id) {
        expect(id).toBe(1);
        tick = undefined;
      },
    },
    () => active,
    async () => {
      calls++;
      if (calls === 1) throw new Error('offline');
    }
  );
  tick?.();
  expect(calls).toBe(0);
  active = true;
  tick?.();
  await Promise.resolve();
  tick?.();
  expect(calls).toBe(2);
  stop();
  expect(tick).toBeUndefined();
});
