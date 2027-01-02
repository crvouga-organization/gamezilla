import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SpaceControlSession } from '@product/spaces-client/space-device-control-bar';
import { SPACE_SETTINGS_HOME } from '@product/spaces-client/space-management-context';
import { SpaceManagementView } from '@product/spaces-client/space-management-view';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';

afterEach(cleanup);

function openSettings(
  end: 'stop' | 'leave',
  device: { readonly following: boolean; readonly online: boolean }
) {
  const time = createHarnessClock();
  const chosen = mock(() => undefined);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <SpaceControlSession
          online={device.online}
          following={device.following}
          onTakeControl={() => undefined}
        >
          <SpaceManagementView
            page={SPACE_SETTINGS_HOME[end === 'stop' ? 'manager' : 'member']}
            canManage={end === 'stop'}
            onNavigate={() => undefined}
            onClose={() => undefined}
            people={null}
            spaceName="Friday chess"
            onStop={end === 'stop' ? chosen : undefined}
            onLeave={end === 'leave' ? chosen : undefined}
          />
        </SpaceControlSession>
      </TaskContext>
    </ClockProvider>
  ));
  fireEvent.click(
    screen.getByTestId(end === 'stop' ? Handles.spaceStop : Handles.spaceLeave)
  );
  return chosen;
}

// regression: space-end-open-to-following-device
test.each([
  { end: 'stop', following: false, online: true, chosen: 1 },
  { end: 'leave', following: false, online: true, chosen: 1 },
  { end: 'stop', following: true, online: true, chosen: 0 },
  { end: 'leave', following: true, online: true, chosen: 0 },
  { end: 'stop', following: true, online: false, chosen: 0 },
  { end: 'leave', following: true, online: false, chosen: 1 },
] as const)(
  'Space settings let a device $end (following $following, online $online) $chosen time',
  ({ end, following, online, chosen }) => {
    expect(openSettings(end, { following, online })).toHaveBeenCalledTimes(
      chosen
    );
  }
);
