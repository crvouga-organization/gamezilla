import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SpaceVisit } from '@product/space-ui-client/visit';
import { SpaceControlSession } from '@product/spaces-client/space-device-control-bar';
import {
  SPACE_SETTINGS_HOME,
  type SpaceManagementPage,
} from '@product/spaces-client/space-management-context';
import { SpaceManagementView } from '@product/spaces-client/space-management-view';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

function openSettings(canManage: boolean) {
  const time = createHarnessClock();
  const [page, setPage] = createSignal<SpaceManagementPage>(
    SPACE_SETTINGS_HOME[canManage ? 'manager' : 'member']
  );
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <SpaceManagementView
          page={page()}
          onNavigate={setPage}
          onClose={mock()}
          spaceName="Game night"
          canManage={canManage}
          people={null}
        />
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  return page;
}

const tabNames = () => screen.getAllByRole('tab').map((tab) => tab.textContent);

test('a guest opens Space settings straight onto Sound, with the Game music switch', () => {
  const page = openSettings(false);
  expect(page()).toEqual({ area: 'settings', tab: 'sound' });
  expect(tabNames()).toEqual(['Sound', 'People']);
  expect(screen.getByTestId('settings-music-switch')).toBeTruthy();
  expect(screen.queryByTestId(Handles.spaceSettingsName)).toBeNull();
});

test('whoever manages the space keeps General first and reaches Sound beside it', () => {
  const page = openSettings(true);
  expect(page()).toEqual({ area: 'settings', tab: 'general' });
  expect(tabNames()).toEqual(['General', 'Sound', 'People']);
  expect(screen.getByTestId(Handles.spaceSettingsName).textContent).toBe(
    'Game night'
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Sound' }));
  flush();
  expect(page()).toEqual({ area: 'settings', tab: 'sound' });
  expect(screen.getByTestId('settings-music-switch')).toBeTruthy();
});

test('a following device keeps Space settings enabled and opens Sound controls even in presence-only mode', () => {
  const time = createHarnessClock();
  const [page, setPage] = createSignal<SpaceManagementPage | null>(null);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <SpaceControlSession
          runsRoom
          online
          following
          onTakeControl={() => undefined}
        >
          <SpaceVisit
            notice={null}
            visit={{
              spaceName: 'Game night',
              hostName: 'Avery',
              onBack: mock(),
              onMembers: mock(),
              onSettings: () => setPage(SPACE_SETTINGS_HOME.member),
              onStop: mock(),
              onMinimize: mock(),
              onPersonAction: mock(),
              testIds: { settings: Handles.spaceSettings },
            }}
          >
            <Show when={page()}>
              {(current) => (
                <SpaceManagementView
                  page={current()}
                  onNavigate={setPage}
                  onClose={() => setPage(null)}
                  spaceName="Game night"
                  canManage={false}
                  presenceOnly
                  people={null}
                />
              )}
            </Show>
          </SpaceVisit>
        </SpaceControlSession>
      </TaskContext>
    </ClockProvider>
  ));
  flush();

  const settingsButton = screen.getByTestId(Handles.spaceSettings);
  expect(settingsButton.hasAttribute('disabled')).toBe(false);
  fireEvent.click(settingsButton);
  flush();

  expect(page()).toEqual({ area: 'settings', tab: 'sound' });
  expect(tabNames()).toEqual(['Sound', 'People']);
  expect(screen.getByTestId('sound-effects-switch')).toBeTruthy();
  expect(screen.getByTestId('settings-companion-speech-switch')).toBeTruthy();
  expect(screen.getByTestId('settings-music-switch')).toBeTruthy();
  expect(screen.queryByTestId(Handles.spaceSettingsName)).toBeNull();
});

// regression: space-bar-end-beside-minimize
test.each([
  { role: 'host', offered: 'Stop space', never: 'Leave space' },
  { role: 'guest', offered: 'Leave space', never: 'Stop space' },
] as const)(
  'a $role finds one way out in Space settings, $offered, and it closes them first',
  ({ role, offered, never }) => {
    const calls: string[] = [];
    const time = createHarnessClock();
    renderWithI18n(() => (
      <ClockProvider clock={time.clock} timers={time.timers}>
        <TaskContext viewport={{ width: 390, height: 844 }}>
          <SpaceManagementView
            page={SPACE_SETTINGS_HOME[role === 'host' ? 'manager' : 'member']}
            onNavigate={mock()}
            onClose={() => calls.push('close')}
            spaceName="Game night"
            canManage={role === 'host'}
            people={null}
            onLeave={() => calls.push('Leave space')}
            onStop={
              role === 'host' ? () => calls.push('Stop space') : undefined
            }
          />
        </TaskContext>
      </ClockProvider>
    ));
    flush();
    expect(screen.queryByRole('button', { name: never })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: offered }));
    expect(calls).toEqual(['close', offered]);
  }
);
