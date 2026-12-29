import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SampleAction } from '@platform/ui-evidence-client/testing';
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
  readonly hostOffline?: boolean;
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
          hostOffline={device.hostOffline ?? false}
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
    expect(screen.getByTestId('space-device-control-status')).toHaveTextContent(
      words
    );
    expect(screen.queryByTestId('space-device-reason')).toBeNull();
    cleanup();
  }
});

// regression: mirror-keeps-empty-room-after-offline
test.each([
  ['loses its connection', 'online', 'Reconnect to use this device.'],
  ['waits for the host', 'hostOffline', 'Alice is offline'],
] as const)(
  'a mirror that %s says so in its banner and takes no room for it',
  (_state, cause, words) => {
    const [away, setAway] = createSignal(false);
    renderDevice({
      get online() {
        return cause !== 'online' || !away();
      },
      get hostOffline() {
        return cause === 'hostOffline' && away();
      },
    });
    const banner = screen.getByTestId('space-device-control-status');
    const takeOver = screen.getByTestId('space-use-this-device');
    const part = (name: string) =>
      document.querySelector(`[data-component="${name}"]`);
    for (const waits of [true, false]) {
      setAway(waits);
      flush();
      expect(screen.getByTestId('space-device-control-status')).toBe(banner);
      expect(banner).toHaveTextContent('Spectating');
      expect(banner).toHaveTextContent(waits ? words : REASON);
      expect(takeOver.hasAttribute('disabled')).toBe(waits);
      expect(part('ToastStackReserve')).toBeNull();
      expect(part('SpaceSessionNotice')).toBeNull();
    }
  }
);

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
