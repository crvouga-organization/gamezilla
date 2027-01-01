import { afterEach, beforeAll, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import type { SpaceCardData } from '@product/collab-ui-client/space-directory';
import { preloadSpaceCards } from '@product/collab-ui-client/testing';
import { BrowseGames } from '@product/quick-play-client/browse-games';
import {
  preloadSpacesList,
  SpacesLobbyView,
} from '@product/spaces-client/spaces-lobby-view';
import {
  FRIEND_SPACE,
  HOSTED_SPACE,
  JOINED_SPACE,
  LOBBY_SPACES,
} from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

beforeAll(async () => {
  await Promise.all([preloadSpaceCards(), preloadSpacesList()]);
});

afterEach(cleanup);

test.each(['Puzzles', 'Online', 'Bots'])(
  'Games keeps %s while the first space loads and resets on a new visit',
  (mode) => {
    const [loading, setLoading] = createSignal(false);
    const [spaces, setSpaces] = createSignal<readonly SpaceCardData[]>([]);
    renderWithI18n(() => (
      <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
        <SpacesLobbyView
          status={loading() ? 'loading' : 'ready'}
          hostedCount={spaces().length}
          spaces={spaces()}
          onOpenSpace={() => undefined}
          onPlayNow={() => undefined}
          renderGames={() => (
            <BrowseGames
              games={[
                {
                  id: 'draughts',
                  name: 'Draughts',
                  alsoCalled: 'checkers',
                  goal: 'Take all the pieces.',
                  kinds: ['computer', 'person', 'puzzle'],
                },
              ]}
              onPlay={() => setLoading(true)}
            />
          )}
        />
      </TaskContext>
    ));
    const click = (element: HTMLElement) => {
      fireEvent.click(element);
      flush();
    };
    click(screen.getByTestId(Handles.spacesGamesTab));
    click(screen.getByRole('radio', { name: mode }));
    click(screen.getByTestId('browse-game-draughts'));
    setSpaces([HOSTED_SPACE]);
    setLoading(false);
    flush();
    expect(screen.getByRole('radio', { name: mode })).toBeChecked();
    click(screen.getByTestId(Handles.spacesActiveTab));
    click(screen.getByTestId(Handles.spacesGamesTab));
    expect(screen.getByRole('radio', { name: 'All games' })).toBeChecked();
  }
);

function mountWide(spaces: readonly SpaceCardData[], hosted: number) {
  return renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 1280, height: 800 }}>
      <SpacesLobbyView
        status="ready"
        hostedCount={hosted}
        spaces={spaces}
        onOpenSpace={() => undefined}
        onPlayNow={() => undefined}
      />
    </TaskContext>
  )).container;
}

function placement(container: HTMLElement, space: SpaceCardData): string {
  const card = container.querySelector(
    `[data-testid="${Handles.spaceLobbyCard(space.spaceId)}"]`
  );
  if (card === null) return 'missing';
  return card.closest('[data-component="Grid"]') === null ? 'full' : 'paired';
}

test('an odd group, and a lone card, keep one column each', () => {
  const container = mountWide([HOSTED_SPACE, FRIEND_SPACE, JOINED_SPACE], 1);
  expect(placement(container, HOSTED_SPACE)).toBe('paired');
  expect(placement(container, FRIEND_SPACE)).toBe('paired');
  expect(placement(container, JOINED_SPACE)).toBe('paired');
  cleanup();
  expect(placement(mountWide([HOSTED_SPACE], 1), HOSTED_SPACE)).toBe('paired');
});

test('even groups pair every card, and every space wears its own mark', () => {
  const container = mountWide(LOBBY_SPACES, 2);
  for (const space of LOBBY_SPACES) {
    expect(placement(container, space)).toBe('paired');
  }
  expect(
    container.querySelectorAll('[data-component="MonogramTile"]').length
  ).toBe(LOBBY_SPACES.length);
});

test('a live space update or a new active badge keeps existing cards mounted', () => {
  const [spaces, setSpaces] = createSignal<readonly SpaceCardData[]>([
    HOSTED_SPACE,
  ]);
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <SpacesLobbyView
        status="ready"
        hostedCount={1}
        spaces={spaces()}
        showDiscover
        onOpenSpace={() => undefined}
        onPlayNow={() => undefined}
      />
    </TaskContext>
  ));
  const id = Handles.spaceLobbyCard(HOSTED_SPACE.spaceId);
  const card = screen.getByTestId(id);
  const tab = screen.getByRole('tab', { name: /Active/ });
  expect(tab.textContent).toContain('1');
  setSpaces([{ ...HOSTED_SPACE, title: 'Afternoon games' }]);
  flush();
  expect(screen.getByTestId(id)).toBe(card);
  expect(card.textContent).toContain('Afternoon games');
  setSpaces([HOSTED_SPACE, FRIEND_SPACE]);
  flush();
  expect(screen.getByTestId(id)).toBe(card);
  expect(tab.textContent).toContain('2');
  expect(
    screen.getByTestId(Handles.spaceLobbyCard(FRIEND_SPACE.spaceId))
  ).toBeTruthy();
});

test('wide space cards announce the host and visible action with the destination', () => {
  mountWide([FRIEND_SPACE], 0);
  const card = screen.getByRole('button', { name: /^Join space robin_42/ });
  expect(card).toHaveAccessibleName(
    'Join space robin_42’s space R robin_42’s space Join Hosted by robin_42 No one else here'
  );
});
