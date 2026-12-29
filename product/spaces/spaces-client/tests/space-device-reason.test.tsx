import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  Observation,
  SampleAction,
} from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GameVisit } from '@product/space-ui-client/testing';
import { SpaceControlSession } from '@product/spaces-client/space-device-control-bar';
import { useConfirmedHostAbsence } from '@product/spaces-client/use-confirmed-host-absence';
import { cleanup, screen } from '@solidjs/testing-library';

import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const REASON = 'Another device is in control.';

type Device = {
  readonly width?: number;
  readonly following?: boolean;
  readonly online?: boolean;
  readonly controllerAbsent?: boolean;
  readonly failed?: boolean;
};

function renderDevice(device: Device): void {
  const time = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext
        scope="content"
        viewport={{ width: device.width ?? 390, height: 844 }}
      >
        <SpaceControlSession
          runsRoom
          hostName="Alice"
          online={device.online ?? true}
          following={device.following ?? true}
          controllerAbsent={device.controllerAbsent ?? false}
          failed={device.failed ?? false}
          onTakeControl={() => {}}
        >
          <GameVisit members={() => {}} back={() => {}} leave={() => {}}>
            <SampleAction>Move</SampleAction>
          </GameVisit>
        </SpaceControlSession>
      </TaskContext>
    </ClockProvider>
  ));
}

test('a phone that mirrors another device says in words why it only watches', () => {
  renderDevice({});
  expect(screen.getByText('Spectating')).toBeTruthy();
  expect(screen.getByTestId('space-device-reason').textContent).toBe(REASON);
  expect(screen.getByTestId('space-use-this-device')).toBeTruthy();
});

test('a more specific explanation replaces the general one', () => {
  const specific: readonly (readonly [Device, string])[] = [
    [{ controllerAbsent: true }, 'Your other device is disconnected.'],
    [{ failed: true }, 'Couldn’t switch devices. Try again.'],
    [{ online: false }, 'Reconnect to use this device.'],
  ];
  for (const [device, words] of specific) {
    renderDevice(device);
    expect(screen.getAllByText(words).length).toBeGreaterThan(0);
    if (device.online !== false) {
      expect(
        screen.getByTestId('space-device-control-status')
      ).toHaveTextContent(words);
    }
    expect(screen.queryByTestId('space-device-reason')).toBeNull();
    cleanup();
  }
});

test('only the mirror has a banner above the wide toolbar', () => {
  renderDevice({ following: false });
  expect(screen.queryByTestId('space-device-reason')).toBeNull();
  cleanup();
  renderDevice({ width: 1440 });
  expect(
    screen.getByText('Spectating').closest('header')?.firstElementChild
  ).toBe(screen.getByTestId('space-device-control-status'));
  expect(screen.getByTestId('space-device-reason').textContent).toBe(REASON);
});

test('each missing host check holds play immediately and waits two seconds before naming the host', () => {
  const [absent, setAbsent] = createSignal(false);
  function Guest() {
    const confirmed = useConfirmedHostAbsence(absent);
    return (
      <SpaceControlSession
        online
        following={false}
        hostName="Alice"
        checking={absent() && !confirmed()}
        hostOffline={absent() && confirmed()}
        onTakeControl={() => {}}
      >
        <GameVisit members={() => {}} back={() => {}} leave={() => {}}>
          <SampleAction>Move</SampleAction>
        </GameVisit>
      </SpaceControlSession>
    );
  }
  const { clock, timers } = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <Guest />
      </TaskContext>
    </ClockProvider>
  ));
  const stage = screen.getByText('Move').closest('fieldset');
  for (const duration of [1999, 2000, 1999]) {
    setAbsent(true);
    flush();
    expect(stage?.disabled).toBe(true);
    expect(screen.getByTestId('space-sync-indicator')).toBeTruthy();
    clock.advance(duration);
    flush();
    const notice = screen.queryByTestId('space-host-offline');
    if (duration < 2000) expect(notice).toBeNull();
    else {
      expect(notice?.textContent).toContain('Alice is offline');
      expect(notice?.textContent).toContain('Reconnecting automatically');
    }
    expect(stage?.disabled).toBe(true);
    setAbsent(false);
    flush();
    expect(stage?.disabled).toBe(false);
    expect(screen.queryByTestId('space-host-offline')).toBeNull();
  }
});

// regression: host-offline-forgotten-at-every-update
test('updates while the host is away neither delay nor withdraw that they are offline', () => {
  const [host, setHost] = createSignal({ away: true });
  const { clock, timers } = createHarnessClock();
  function Reading() {
    const offline = useConfirmedHostAbsence(() => host().away);
    return (
      <Observation testId="host">
        {offline() ? 'offline' : 'checking'}
      </Observation>
    );
  }
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <Reading />
    </ClockProvider>
  ));
  const seen: (string | null)[] = [];
  for (let second = 0; second < 4; second++) {
    setHost({ away: true });
    flush();
    seen.push(screen.getByTestId('host').textContent);
    clock.advance(1_000);
    flush();
  }
  expect(seen).toEqual(['checking', 'checking', 'offline', 'offline']);
});

// regression: control-moved-message-cut-off-by-update
test('updates leave the message that control moved here up for its five seconds', () => {
  const [device, setDevice] = createSignal({ following: true });
  const { clock, timers } = createHarnessClock();
  renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <SpaceControlSession
          online
          following={device().following}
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
  const shown: boolean[] = [];
  for (let second = 0; second < 6; second++) {
    setDevice({ following: false });
    flush();
    shown.push(screen.queryByText('Control moved here.') !== null);
    clock.advance(1_000);
    flush();
  }
  expect(shown).toEqual([true, true, true, true, true, false]);
});
