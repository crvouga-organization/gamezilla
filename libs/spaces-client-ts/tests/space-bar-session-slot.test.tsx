import { afterEach, expect, test } from 'bun:test';
import { SpaceControlSession } from '@libs/spaces-client-ts/space-device-control-bar';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { GameVisit } from '@pkgs/space-ui-client-ts/testing';
import { SampleAction } from '@pkgs/ui-evidence-client-ts/testing';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

test('compact SpaceBar keeps a reserved session status slot across syncing and synced states', () => {
  const { clock, timers } = createHarnessClock();
  const [checking, setChecking] = createSignal(true);
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <SpaceControlSession
          runsRoom={false}
          hostName="Alice"
          online
          following={false}
          checking={checking()}
          hostOffline={false}
          onTakeControl={() => {}}
        >
          <GameVisit members={() => {}} back={() => {}} leave={() => {}}>
            <SampleAction>Move</SampleAction>
          </GameVisit>
        </SpaceControlSession>
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  const status = screen.getByTestId('space-device-control-status');
  const slot = status.parentElement;
  expect(slot?.getAttribute('data-has-session')).toBe('true');
  expect(
    screen.queryByRole('status', { name: /Waiting for the space to sync/ })
  ).not.toBeNull();

  setChecking(false);
  flush();
  expect(
    screen.queryByRole('status', { name: /Waiting for the space to sync/ })
  ).toBeNull();
  expect(screen.getByTestId('space-device-control-status').parentElement).toBe(
    slot
  );
  expect(slot?.getAttribute('data-has-session')).toBe('true');
});
