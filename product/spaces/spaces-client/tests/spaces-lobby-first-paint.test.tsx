import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { observeSolidDiagnostics } from '@platform/bun-test-solid-client/diagnostics';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { SpaceCardTestIds } from '@product/collab-ui-client/testing';
import { LobbyAccountActionView } from '@product/spaces-client/lobby-account-action';
import {
  preloadSpacesList,
  SpacesScreenView,
} from '@product/spaces-client/spaces-screen-view';
import { LOBBY_SPACES } from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mount(
  hostedCount: number,
  spaces: typeof LOBBY_SPACES,
  accountAction?: () => JSX.Element
): void {
  const time = createHarnessClock();
  const size = { width: 390, height: 844 };
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={size} collection={size}>
        <SpacesScreenView
          status="ready"
          hostedCount={hostedCount}
          spaces={spaces}
          accountAction={accountAction?.()}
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

test('a first visit connects New space to choosing a game without requiring an account', () => {
  mount(0, []);
  expect(screen.getByText('No spaces yet')).toBeVisible();
  expect(
    screen.getByText(
      'Choose New space to pick a game. Play solo or invite friends with a link.'
    )
  ).toBeVisible();
  expect(screen.getByTestId(Handles.spaceStart)).toHaveTextContent('New space');
});

test('spaces screen never shows Play now or sign-in prompts', async () => {
  mount(0, [], () => (
    <LobbyAccountActionView
      canUseFriends={false}
      needsName={false}
      signIn={() => undefined}
      chooseName={() => undefined}
    />
  ));
  expect(screen.queryByTestId(Handles.playNow)).toBeNull();
  expect(screen.queryByTestId('lobby-sign-in')).toBeNull();

  cleanup();
  await preloadSpacesList();
  const space = present(LOBBY_SPACES[0], 'a space to list');
  mount(1, [space], () => (
    <LobbyAccountActionView
      canUseFriends={false}
      needsName={false}
      signIn={() => undefined}
      chooseName={() => undefined}
    />
  ));
  await screen.findByTestId(Handles.spaceLobbyCard(space.spaceId));
  expect(screen.queryByTestId(Handles.playNow)).toBeNull();
  expect(screen.queryByTestId('lobby-sign-in')).toBeNull();
});

// regression: lobby-prompt-read-untracked
test('the lobby reads the account prompt it is given without an untracked read', async () => {
  await preloadSpacesList();
  const settled = observeSolidDiagnostics();
  const [named, setNamed] = createSignal(false);
  mount(0, [], () =>
    named() ? undefined : (
      <LobbyAccountActionView
        canUseFriends
        needsName
        signIn={() => undefined}
        chooseName={() => undefined}
      />
    )
  );
  expect(screen.getByText('No spaces yet')).toBeVisible();
  setNamed(true);
  flush();
  expect(screen.queryByTestId('lobby-complete-profile')).toBeNull();
  settled();
});
