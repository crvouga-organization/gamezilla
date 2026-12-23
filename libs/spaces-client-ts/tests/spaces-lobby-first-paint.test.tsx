import { afterEach, expect, test } from 'bun:test';
import { QuickPlayShelfView } from '@libs/quick-play-client-ts/quick-play-shelf-view';
import { LobbyAccountActionView } from '@libs/spaces-client-ts/lobby-account-action';
import {
  preloadSpacesList,
  SpacesScreenView,
} from '@libs/spaces-client-ts/spaces-screen-view';
import { LOBBY_SPACES } from '@libs/spaces-client-ts/spaces-story.example';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { observeSolidDiagnostics } from '@pkgs/bun-test-solid-client-ts/diagnostics';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { SpaceCardTestIds } from '@pkgs/collab-ui-client-ts/testing';
import { Heading } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';
import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mount(
  hostedCount: number,
  spaces: typeof LOBBY_SPACES,
  accountAction?: () => JSX.Element,
  play?: () => JSX.Element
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
          showDiscover
          play={play?.()}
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

test('lobby account prompt stays inside the active panel below empty and listed content', async () => {
  const [canUseFriends, setCanUseFriends] = createSignal<boolean | null>(false);
  mount(0, [], () => (
    <LobbyAccountActionView
      canUseFriends={canUseFriends()}
      needsName={false}
      signIn={() => undefined}
      chooseName={() => undefined}
    />
  ));
  const ready = screen.getByTestId(Handles.spacesListReady);
  const emptyTitle = screen.getByText('No spaces yet');
  const prompt = screen.getByTestId('lobby-sign-in');
  expect(ready.contains(prompt)).toBe(true);
  expect(
    Boolean(
      emptyTitle.compareDocumentPosition(prompt) &
        Node.DOCUMENT_POSITION_FOLLOWING
    )
  ).toBe(true);

  setCanUseFriends(true);
  flush();
  expect(screen.queryByTestId('lobby-sign-in')).toBeNull();
  expect(screen.getByTestId(Handles.spacesListReady)).toBe(ready);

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
  const card = await screen.findByTestId(Handles.spaceLobbyCard(space.spaceId));
  const listedPrompt = screen.getByTestId('lobby-sign-in');
  expect(
    screen.getByTestId(Handles.spacesListReady).contains(listedPrompt)
  ).toBe(true);
  expect(
    Boolean(
      card.compareDocumentPosition(listedPrompt) &
        Node.DOCUMENT_POSITION_FOLLOWING
    )
  ).toBe(true);
});

test('the games to play come before the spaces and share one scroll', async () => {
  await preloadSpacesList();
  const space = present(LOBBY_SPACES[0], 'a space to list');
  mount(1, [space], undefined, () => (
    <Heading purpose="section">Games to play</Heading>
  ));
  const card = await screen.findByTestId(Handles.spaceLobbyCard(space.spaceId));
  const games = screen.getByText('Games to play');
  expect(
    games.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  const scroller = games.closest('[data-component="ScreenBodyScrollView"]');
  expect(scroller).not.toBeNull();
  expect(scroller?.contains(card)).toBe(true);
});

test('an app without games has no shelf standing empty', () => {
  mount(0, [], undefined, () => (
    <QuickPlayShelfView onPlay={() => undefined} />
  ));
  expect(screen.getByText('No spaces yet')).not.toBeNull();
  expect(document.querySelector('[data-component="PlayShelf"]')).toBeNull();
});

test('lobby account prompt follows the screen while the hosted count and the space list stay the same', () => {
  const finish = observeSolidDiagnostics();
  const [canUseFriends, setCanUseFriends] = createSignal(false);
  mount(0, [], () =>
    canUseFriends() ? (
      <LobbyAccountActionView
        canUseFriends
        needsName
        signIn={() => undefined}
        chooseName={() => undefined}
      />
    ) : (
      <LobbyAccountActionView
        canUseFriends={false}
        needsName={false}
        signIn={() => undefined}
        chooseName={() => undefined}
      />
    )
  );
  screen.getByTestId('lobby-sign-in');

  setCanUseFriends(true);
  flush();
  expect(screen.queryByTestId('lobby-sign-in')).toBeNull();
  screen.getByTestId('lobby-complete-profile');
  finish();
});

test('lobby account prompt mounts fresh when hosted count or space list changes instead of shifting in place', async () => {
  await preloadSpacesList();
  const space = present(LOBBY_SPACES[0], 'a space to list');
  const [hostedCount, setHostedCount] = createSignal(0);
  const [spaces, setSpaces] = createSignal<typeof LOBBY_SPACES>([]);
  const time = createHarnessClock();
  const size = { width: 390, height: 844 };
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext scope="content" viewport={size} collection={size}>
        <SpacesScreenView
          status="ready"
          hostedCount={hostedCount()}
          spaces={spaces()}
          showDiscover
          accountAction={
            <LobbyAccountActionView
              canUseFriends
              needsName
              signIn={() => undefined}
              chooseName={() => undefined}
            />
          }
          onStartSpace={() => Promise.resolve()}
          onOpenSpace={() => undefined}
          cardActions={{ onCopyLink: () => undefined }}
        />
      </TaskContext>
    </ClockProvider>
  ));

  const emptyMenu = screen
    .getByTestId('lobby-complete-profile')
    .closest('[data-component="MenuList"]');
  expect(emptyMenu).not.toBeNull();

  setHostedCount(1);
  flush();
  const countedMenu = screen
    .getByTestId('lobby-complete-profile')
    .closest('[data-component="MenuList"]');
  expect(countedMenu).not.toBeNull();
  expect(countedMenu).not.toBe(emptyMenu);
  expect(emptyMenu?.isConnected).toBe(false);

  setSpaces([space]);
  flush();
  await screen.findByTestId(Handles.spaceLobbyCard(space.spaceId));
  const listedMenu = screen
    .getByTestId('lobby-complete-profile')
    .closest('[data-component="MenuList"]');
  expect(listedMenu).not.toBeNull();
  expect(listedMenu).not.toBe(countedMenu);
  expect(countedMenu?.isConnected).toBe(false);
});

// regression: lobby-prompt-read-untracked
test('the account prompt follows what the lobby is given', async () => {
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
  expect(screen.getByTestId('lobby-complete-profile')).not.toBeNull();
  setNamed(true);
  flush();
  expect(screen.queryByTestId('lobby-complete-profile')).toBeNull();
  settled();
});
