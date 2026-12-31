import { afterEach, expect, mock, test } from 'bun:test';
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
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mount(
  hostedCount: number,
  spaces: typeof LOBBY_SPACES,
  accountAction?: () => JSX.Element,
  onPlayNow: () => void = () => undefined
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
          accountAction={accountAction?.()}
          onStartSpace={() => Promise.resolve()}
          onOpenSpace={() => undefined}
          onPlayNow={onPlayNow}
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

test('one press in an empty lobby starts a game', () => {
  const onPlayNow = mock();
  mount(0, [], undefined, onPlayNow);
  const play = screen.getByRole('button', { name: 'Play now' });
  expect(play).toBe(screen.getByTestId(Handles.playNow));
  fireEvent.click(play);
  expect(onPlayNow).toHaveBeenCalledTimes(1);
});

test('a lobby with a space to list offers the spaces and no Play now', async () => {
  await preloadSpacesList();
  const space = present(LOBBY_SPACES[0], 'a space to list');
  mount(1, [space]);
  await screen.findByTestId(Handles.spaceLobbyCard(space.spaceId));
  expect(screen.queryByTestId(Handles.playNow)).toBeNull();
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
          onPlayNow={() => undefined}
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
