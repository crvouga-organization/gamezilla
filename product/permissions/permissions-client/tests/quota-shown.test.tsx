import { afterEach, expect, test } from 'bun:test';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Observation } from '@platform/ui-evidence-client/testing';
import { useQuotaShown } from '@product/permissions-client/use-can';
import { ACTION } from '@product/permissions-shared/permission-catalog';
import { cleanup, render } from '@solidjs/testing-library';
import { flush } from 'solid-js';

afterEach(cleanup);

const RESETS_AT_MS = 60_000;

test('an allowance on an open screen is full again the moment it resets', () => {
  const { clock, timers } = createHarnessClock({ startMs: 0 });
  const isNextDay = () => clock.now() >= RESETS_AT_MS;
  function Probe() {
    const shown = useQuotaShown(
      {
        remaining: () => (isNextDay() ? 20 : 0),
        can: () => ({
          allowed: true,
          policyVersion: 'test',
          resetsAtMs: isNextDay() ? 2 * RESETS_AT_MS : RESETS_AT_MS,
        }),
      },
      ACTION.puzzleRatedSolve
    );
    return <Observation testId="left">{shown().remaining}</Observation>;
  }
  const view = render(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Probe />
    </ClockProvider>
  ));
  clock.advance(RESETS_AT_MS - 1);
  flush();
  expect(view.getByTestId('left').textContent).toBe('0');
  clock.advance(1);
  flush();
  expect(view.getByTestId('left').textContent).toBe('20');
});
