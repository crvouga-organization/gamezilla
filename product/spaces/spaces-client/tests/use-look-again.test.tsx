import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { useLookAgain } from '@product/space-doorbell-client/use-look-again';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const SECOND_MS = 1_000;
const HOUR_MS = 3_600 * SECOND_MS;

function missingPage() {
  const { clock, timers } = createHarnessClock();
  const [missing, setMissing] = createSignal(true);
  const visits: string[] = [];
  const Page = () => {
    useLookAgain(missing, {
      ring: () => visits.push(`ring ${clock.now() / SECOND_MS}`),
      look: () => visits.push(`look ${clock.now() / SECOND_MS}`),
    });
    return null;
  };
  const { unmount } = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Page />
    </ClockProvider>
  ));
  const pass = (ms: number): void => {
    clock.advance(0);
    for (let second = 0; second < ms / SECOND_MS; second += 1)
      clock.advance(SECOND_MS);
  };
  return {
    pass,
    visits,
    setMissing: (next: boolean): void => {
      setMissing(next);
      flush();
    },
    unmount,
  };
}

test('a visitor rings, looks when the host has had time to answer, and tries again less and less often', () => {
  const page = missingPage();
  page.pass(60 * SECOND_MS);
  const start = Number(page.visits[0]?.split(' ')[1]);
  expect(
    page.visits.map((visit) => {
      const [what, when] = visit.split(' ');
      return `${what} ${Number(when) - start}`;
    })
  ).toEqual(['ring 0', 'look 3', 'ring 13', 'look 16', 'ring 36', 'look 39']);
});

test('a visitor gives up after a while', () => {
  const page = missingPage();
  page.pass(HOUR_MS);
  const looks = page.visits.length;
  expect(looks).toBe(30);
  page.pass(HOUR_MS);
  expect(page.visits).toHaveLength(looks);
});

test('it stops once the thing is found, and starts over if it goes missing', () => {
  const page = missingPage();
  page.pass(5 * SECOND_MS);
  expect(page.visits).toHaveLength(2);
  page.setMissing(false);
  page.pass(HOUR_MS);
  expect(page.visits).toHaveLength(2);
  page.setMissing(true);
  page.pass(5 * SECOND_MS);
  expect(page.visits).toHaveLength(4);
});

test('it stops when the page is left', () => {
  const page = missingPage();
  page.unmount();
  page.pass(HOUR_MS);
  expect(page.visits).toEqual([]);
});
