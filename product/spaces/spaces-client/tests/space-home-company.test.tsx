import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { VisitSession } from '@product/space-ui-client/testing';
import { SpaceHomeScreenView } from '@product/spaces-client/space-home-screen-view';
import { SpaceScreenChromeValueProvider } from '@product/spaces-client/space-screen-chrome';
import { SpaceScreenFrame } from '@product/spaces-client/space-screen-frame';
import { LAUNCHER_MODES } from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, screen } from '@solidjs/testing-library';
import { type ComponentProps, createSignal, flush, Show } from 'solid-js';

afterEach(cleanup);

const noop = (): void => {};

const HOSTING: ComponentProps<typeof SpaceScreenChromeValueProvider>['value'] =
  {
    spaceId: 'space-1',
    spaceName: 'Friday game night',
    title: 'Friday game night',
    runsRoom: true,
    hostName: 'avery',
    presentCount: 2,
    people: [],
    hostOffline: false,
    status: 'ready',
    onBack: noop,
    backLabel: undefined,
    backTarget: 'Spaces',
    onMembers: noop,
    onActivity: noop,
    activity: null,
    onSettings: noop,
    onMinimize: noop,
    onLeave: noop,
    onStop: noop,
    onPersonAction: noop,
    personCapabilities: [],
    testIds: {},
  };

// regression: dinosaurs-push-the-games-of-a-space-down
test('company that arrives while a host picks a game stands under the games, not above them', () => {
  const time = createHarnessClock();
  const [here, setHere] = createSignal(false);
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <VisitSession access="active">
          <SpaceScreenChromeValueProvider value={HOSTING}>
            <SpaceScreenFrame>
              <SpaceHomeScreenView
                modes={LAUNCHER_MODES}
                can={{ chooseGame: true, setUpGame: true, managePeople: true }}
                onSelectMode={noop}
                companions={
                  <Show when={here()}>
                    <Phrase purpose="metadata" testId="company">
                      Company
                    </Phrase>
                  </Show>
                }
              />
            </SpaceScreenFrame>
          </SpaceScreenChromeValueProvider>
        </VisitSession>
      </TaskContext>
    </ClockProvider>
  ));
  const tiles = screen.getAllByTestId(new RegExp(`^${Handles.spaceMode('')}`));
  expect(tiles.length).toBeGreaterThan(1);
  expect(screen.queryByTestId('company')).toBeNull();
  setHere(true);
  flush();
  const company = screen.getByTestId('company');
  for (const tile of tiles)
    expect(
      tile.compareDocumentPosition(company) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
});
