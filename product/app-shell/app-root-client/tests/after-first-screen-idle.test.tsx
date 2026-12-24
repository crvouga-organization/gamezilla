import { expect, test } from 'bun:test';
import { AfterFirstScreenIdle } from '@product/app-root-client/after-first-screen-idle';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { fireEvent, render } from '@solidjs/testing-library';

const UNTOUCHED_VISIT_BUDGET_MS = 10_000;

function firstVisit() {
  const time = createHarnessClock();
  let starts = 0;
  const view = render(() => (
    <AfterFirstScreenIdle
      timers={time.timers}
      onDue={() => {
        starts += 1;
      }}
    />
  ));
  return { time, unmount: view.unmount, starts: () => starts };
}

// regression: untouched-first-visit-has-no-account-for-a-minute
test('a first visit nobody touches gets its account and database within seconds', () => {
  const visit = firstVisit();
  expect(visit.starts()).toBe(0);
  visit.time.clock.advance(UNTOUCHED_VISIT_BUDGET_MS);
  expect(visit.starts()).toBe(1);
  visit.unmount();
});

test('a visitor who acts first starts it at once, and only once', () => {
  const visit = firstVisit();
  fireEvent(document, new Event('app:prefetch-now'));
  expect(visit.starts()).toBe(1);
  visit.time.clock.advance(UNTOUCHED_VISIT_BUDGET_MS);
  expect(visit.starts()).toBe(1);
  visit.unmount();
});
