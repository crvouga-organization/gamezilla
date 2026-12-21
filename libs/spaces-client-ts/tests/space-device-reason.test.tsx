import { afterEach, expect, test } from 'bun:test';
import { SpaceControlSession } from '@libs/spaces-client-ts/space-device-control-bar';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { GameVisit } from '@pkgs/space-ui-client-ts/testing';
import { SampleAction } from '@pkgs/ui-evidence-client-ts/testing';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

const REASON = 'Another of your devices is in control.';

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
    expect(screen.queryByTestId('space-device-reason')).toBeNull();
    cleanup();
  }
});

test('the device in control, and a wide screen with the status in its bar, add no line', () => {
  renderDevice({ following: false });
  expect(screen.queryByTestId('space-device-reason')).toBeNull();
  cleanup();
  renderDevice({ width: 1440 });
  expect(screen.getByText('Spectating')).toBeTruthy();
  expect(screen.queryByTestId('space-device-reason')).toBeNull();
});
