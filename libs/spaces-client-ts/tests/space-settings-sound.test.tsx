import { afterEach, expect, mock, test } from 'bun:test';
import { SpaceControlSession } from '@libs/spaces-client-ts/space-device-control-bar';
import {
  SPACE_SETTINGS_HOME,
  type SpaceManagementPage,
} from '@libs/spaces-client-ts/space-management-context';
import { SpaceManagementView } from '@libs/spaces-client-ts/space-management-view';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { SpaceVisit } from '@pkgs/space-ui-client-ts/visit';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush, Show, untrack } from 'solid-js';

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
  expect(untrack(page)).toEqual({ area: 'settings', tab: 'sound' });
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
  expect(untrack(page)).toEqual({ area: 'settings', tab: 'sound' });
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

  expect(untrack(page)).toEqual({ area: 'settings', tab: 'sound' });
  expect(tabNames()).toEqual(['Sound', 'People']);
  expect(screen.getByTestId('sound-effects-switch')).toBeTruthy();
  expect(screen.getByTestId('settings-companion-speech-switch')).toBeTruthy();
  expect(screen.getByTestId('settings-music-switch')).toBeTruthy();
  expect(screen.queryByTestId(Handles.spaceSettingsName)).toBeNull();
});
