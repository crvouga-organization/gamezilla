import { afterEach, expect, test } from 'bun:test';
import { SyntheticUserScreenView } from '@product/synthetic-population-client/synthetic-user-screen-view';
import type { SyntheticUserDetail } from '@product/synthetic-population-shared/population-views';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { AppRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { TaskContext } from '@platform/ui-semantic-client/testing';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const router: AppRouter = {
  push: () => undefined,
  replace: () => undefined,
  back: () => undefined,
  canGoBack: () => false,
};

function syntheticUser(id: string, username: string): SyntheticUserDetail {
  const user: SyntheticUserDetail = {
    id,
    account_id: `account-${username}`,
    username,
    region: 'Berlin, DE',
    paused: false,
    worker_id: 'worker-berlin',
    generation: 3,
    lease_until: '2026-03-14T12:01:00.000Z',
    activity: 'browsing',
    checkpoint: null,
    application_version: '2026.03.14-1',
    last_action: null,
    last_error: null,
    inspection_requested_at: null,
    persona: null,
    created_at: '2026-03-01T09:00:00.000Z',
    updated_at: '2026-03-14T11:59:30.000Z',
    inspection: null,
  };
  return user;
}

const CEDAR = syntheticUser('7d3f0a10-0000-4000-8000-000000000001', 'Cedar');
const MAPLE = syntheticUser('7d3f0a10-0000-4000-8000-000000000002', 'Maple');
const PAUSED_CEDAR: SyntheticUserDetail = { ...CEDAR, paused: true };

function mountControlPanel(first: SyntheticUserDetail) {
  const harness = createHarnessClock();
  const command = Promise.withResolvers<void>();
  const [record, setRecord] = createSignal<SyntheticUserDetail>(first);
  renderWithI18n(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }} destination={router}>
        <SyntheticUserScreenView
          loading={false}
          failed={false}
          user={record()}
          snapshot={null}
          canControl
          canReplay={false}
          onRefresh={() => undefined}
          onCommand={() => command.promise}
          onOpen={() => undefined}
        />
      </TaskContext>
    </ClockProvider>
  ));
  return {
    open: (user: SyntheticUserDetail) => {
      setRecord(user);
      flush();
    },
    finishCommand: async () => {
      command.resolve();
      await command.promise;
      flush();
    },
  };
}

// regression: synthetic-user-restart-outcome-follows-to-next
// regression: synthetic-user-control-wall-polling
test.each(['pause', 'resume', 'restart'] as const)(
  "a %s's outcome stays with the Synthetic User it was for",
  async (command) => {
    const panel = mountControlPanel(
      command === 'resume' ? PAUSED_CEDAR : CEDAR
    );
    fireEvent.click(screen.getByTestId(`synthetic-population-${command}`));
    fireEvent.click(
      screen.getByTestId(`synthetic-population-${command}-confirm`)
    );
    await panel.finishCommand();
    expect(
      screen.queryByTestId(`synthetic-population-${command}-done`)
    ).not.toBeNull();

    panel.open(MAPLE);

    expect(
      screen.queryByTestId(`synthetic-population-${command}-done`)
    ).toBeNull();
    expect(
      screen.queryByTestId(`synthetic-population-${command}-confirm`)
    ).toBeNull();
  }
);

test('only the command that applies is offered beside Restart', () => {
  const panel = mountControlPanel(CEDAR);
  expect(screen.queryByTestId('synthetic-population-pause')).not.toBeNull();
  expect(screen.queryByTestId('synthetic-population-resume')).toBeNull();
  expect(screen.queryByTestId('synthetic-population-restart')).not.toBeNull();

  panel.open(PAUSED_CEDAR);

  expect(screen.queryByTestId('synthetic-population-pause')).toBeNull();
  expect(screen.queryByTestId('synthetic-population-resume')).not.toBeNull();
  expect(screen.queryByTestId('synthetic-population-restart')).not.toBeNull();
});
