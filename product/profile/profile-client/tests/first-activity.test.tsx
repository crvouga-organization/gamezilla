import { expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { useFirstActivity } from '@product/profile-client/use-first-activity';
import { render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

test('an empty feed of one’s own is still arriving for three seconds, then is empty', () => {
  const waits: { run: () => void; ms: number }[] = [];
  const timers = {
    setTimeout: (run: () => void, ms: number) => waits.push({ run, ms }),
    clearTimeout: () => undefined,
    setInterval: () => 0,
    clearInterval: () => undefined,
  };
  const [empty, setEmpty] = createSignal(false);
  let arriving = (): boolean => false;
  function Feed() {
    arriving = useFirstActivity(empty);
    return null;
  }
  render(() => (
    <ClockProvider clock={{ now: () => 0 }} timers={timers}>
      <Feed />
    </ClockProvider>
  ));
  flush();
  expect(arriving()).toBe(false);
  setEmpty(true);
  flush();
  expect(arriving()).toBe(true);
  expect(waits.map(({ ms }) => ms)).toEqual([3000]);
  waits[0]?.run();
  flush();
  expect(arriving()).toBe(false);
});
