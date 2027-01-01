import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SampleAction } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { GameVisit } from '@product/space-ui-client/testing';
import { initialDeviceState } from '@product/spaces-client/create-space-room';
import { spaceDeviceCanControl } from '@product/spaces-client/space-device-command';
import { SpaceControlSession } from '@product/spaces-client/space-device-control-bar';
import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const banner = () => screen.getByTestId('space-device-control-status');
const takeOver = () =>
  screen.getByTestId('space-use-this-device') as HTMLButtonElement;

test('a device with nothing saved for a space its person belongs to starts as a follower', () => {
  const state = initialDeviceState({}, 'alice', 'tablet', true);
  expect(spaceDeviceCanControl(state, 'alice', 'tablet')).toBe(false);
});

test('a device with nothing saved for a space its person has not joined still claims control', () => {
  const state = initialDeviceState({}, 'alice', 'tablet', false);
  expect(spaceDeviceCanControl(state, 'alice', 'tablet')).toBe(true);
});

function renderDevice(width: number) {
  const time = createHarnessClock();
  const [following, setFollowing] = createSignal(true);
  const [checking, setChecking] = createSignal(true);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={{ width, height: 844 }}>
        <SpaceControlSession
          runsRoom
          online={!checking()}
          checking={checking()}
          following={following()}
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
  return { setFollowing, setChecking };
}

for (const width of [390, 1440]) {
  test(`a following device shows Spectating while it syncs and can take over only once synced at ${width} px`, () => {
    const device = renderDevice(width);
    expect(banner().dataset['placement']).toBe('row');
    expect(screen.getByText('Spectating')).toBeTruthy();
    expect(takeOver().disabled).toBe(true);
    device.setChecking(false);
    flush();
    expect(banner().dataset['placement']).toBe('row');
    expect(takeOver().disabled).toBe(false);
  });

  test(`control moving away after this device held it floats Spectating at ${width} px`, () => {
    const device = renderDevice(width);
    device.setFollowing(false);
    device.setChecking(false);
    flush();
    expect(screen.queryByText('Spectating')).toBeNull();
    device.setFollowing(true);
    flush();
    expect(banner().dataset['placement']).toBe('float');
  });
}
