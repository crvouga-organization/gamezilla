import { afterEach, beforeAll, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  type SpaceCardData,
  SpaceDirectory,
} from '@product/collab-ui-client/space-directory';
import { preloadSpaceCards } from '@product/collab-ui-client/testing';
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

import { cleanup, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

beforeAll(async () => {
  await Promise.all([preloadSpaceCards(), preloadSpacesList()]);
});

afterEach(cleanup);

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

test('even groups pair every card, and each has a face', () => {
  const container = mountWide(LOBBY_SPACES, 2);
  for (const space of LOBBY_SPACES) {
    expect(placement(container, space)).toBe('paired');
    expect(
      screen
        .getByTestId(Handles.spaceLobbyCard(space.spaceId))
        .querySelector('[data-component="Avatar"]')
    ).not.toBeNull();
  }
  expect(container.querySelector('[data-component="MonogramTile"]')).toBeNull();
});

test("a card without a game underway wears its host's own avatar", () => {
  const { container } = renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 1280, height: 800 }}>
      <SpaceDirectory
        spaces={LOBBY_SPACES}
        onOpenSpace={() => undefined}
        access={() => 'open'}
        identify={() => undefined}
        recordId={Handles.spaceLobbyCard}
        member={(person, purpose) => (
          <span data-face={purpose}>{person.id}</span>
        )}
      />
    </TaskContext>
  ));
  const owners = [...container.querySelectorAll('[data-face="owner"]')];
  expect(owners.map((face) => face.textContent)).toEqual(
    LOBBY_SPACES.map((space) => space.host?.id ?? 'no host')
  );
});

test('a live space update keeps existing cards mounted without filter tabs', () => {
  const [spaces, setSpaces] = createSignal<readonly SpaceCardData[]>([
    HOSTED_SPACE,
  ]);
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <SpacesLobbyView
        status="ready"
        hostedCount={1}
        spaces={spaces()}
        onOpenSpace={() => undefined}
      />
    </TaskContext>
  ));
  const id = Handles.spaceLobbyCard(HOSTED_SPACE.spaceId);
  const card = screen.getByTestId(id);
  expect(screen.queryByRole('tablist')).toBeNull();
  setSpaces([{ ...HOSTED_SPACE, title: 'Afternoon games' }]);
  flush();
  expect(screen.getByTestId(id)).toBe(card);
  expect(card.textContent).toContain('Afternoon games');
  setSpaces([HOSTED_SPACE, FRIEND_SPACE]);
  flush();
  expect(screen.getByTestId(id)).toBe(card);
  expect(
    screen.getByTestId(Handles.spaceLobbyCard(FRIEND_SPACE.spaceId))
  ).toBeTruthy();
});

test('wide space cards announce the host and visible action with the destination', () => {
  mountWide([FRIEND_SPACE], 0);
  const card = screen.getByRole('button', { name: /^Join space robin_42/ });
  expect(card).toHaveAccessibleName(
    'Join space robin_42’s space robin_42’s space Join Hosted by robin_42 No one else here'
  );
});

test('spaces grid collapses to a single column on mobile and expands on wider screens', () => {
  const container = mountWide([HOSTED_SPACE, FRIEND_SPACE], 1);
  const grid = container.querySelector('[data-component="Grid"]');
  expect(grid?.className).toContain('grid-cols-1');
  expect(grid?.className).toContain('md:grid-cols-2');
  expect(grid?.className).toContain('lg:grid-cols-3');
});
