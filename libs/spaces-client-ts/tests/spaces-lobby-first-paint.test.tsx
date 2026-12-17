import { afterEach, expect, test } from 'bun:test';
import {
  preloadSpacesList,
  SpacesScreenView,
} from '@libs/spaces-client-ts/spaces-screen-view';
import { LOBBY_SPACES } from '@libs/spaces-client-ts/spaces-story.example';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { SpaceCardTestIds } from '@pkgs/collab-ui-client-ts/testing';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, screen } from '@solidjs/testing-library';

afterEach(cleanup);

function mount(hostedCount: number, spaces: typeof LOBBY_SPACES): void {
  const time = createHarnessClock();
  const size = { width: 390, height: 844 };
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={size} collection={size}>
        <SpacesScreenView
          status="ready"
          hostedCount={hostedCount}
          spaces={spaces}
          onStartSpace={() => Promise.resolve()}
          onOpenSpace={() => undefined}
          cardActions={{ onCopyLink: () => undefined }}
        />
      </TaskContext>
    </ClockProvider>
  ));
}

// regression: lobby-card-menu-arrives-late
test('a space card is first shown with its menu already in place', async () => {
  await preloadSpacesList();
  const space = present(LOBBY_SPACES[0], 'a space to list');
  mount(1, [space]);
  await screen.findByTestId(Handles.spaceLobbyCard(space.spaceId));
  expect(
    screen.getByTestId(SpaceCardTestIds.menu(space.spaceId))
  ).not.toBeNull();
});

// regression: lobby-empty-state-pushed-down
test('a counted space whose card is still loading is never called no spaces', () => {
  mount(1, []);
  expect(screen.getByTestId(Handles.spacesHostingCount).textContent).toBe(
    'Hosting 1 space'
  );
  expect(screen.queryByText('No spaces yet')).toBeNull();
});
