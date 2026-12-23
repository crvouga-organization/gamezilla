import { afterEach, expect, mock, test } from 'bun:test';
import { SPACE_QUICK_ACTIONS_TEST_ID } from '@libs/spaces-client-ts/space-home-actions';
import {
  SpaceHomeScreenView,
  spaceHomePeople,
  spaceLauncherGames,
} from '@libs/spaces-client-ts/space-home-screen-view';
import {
  type SpaceScreenChromeValue,
  SpaceScreenChromeValueProvider,
} from '@libs/spaces-client-ts/space-screen-chrome';
import { SpaceScreenFrame } from '@libs/spaces-client-ts/space-screen-frame';
import {
  GAMES,
  LAUNCHER_GAMES,
  launcherKey,
} from '@libs/spaces-client-ts/spaces-story.example';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { VisitSession } from '@pkgs/space-ui-client-ts/testing';
import type { SpacePerson as SpaceShellPerson } from '@pkgs/space-ui-client-ts/visit';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { paintedFrame } from './painted-frame';

type Viewpoint = 'host' | 'guest';

afterEach(cleanup);

const noop = (): void => {};

const AVERY: SpaceShellPerson = {
  id: 'avery',
  kind: 'person',
  name: 'avery',
  host: true,
};
const GUESTS: readonly SpaceShellPerson[] = ['sam', 'jo', 'kit', 'lee'].map(
  (name) => ({ id: name, kind: 'person', name })
);

function chrome(input: {
  role: Viewpoint;
  people: readonly SpaceShellPerson[];
  onPeopleRead?: () => void;
  onSettings?: () => void;
  onPeople?: () => void;
  onActivity?: () => void;
}): SpaceScreenChromeValue {
  return {
    spaceId: 'space-1',
    spaceName: 'Friday game night',
    title: 'Friday game night',
    runsRoom: input.role === 'host',
    hostName: 'avery',
    presentCount: input.people.length,
    presentPeople: input.people.map((person) => ({
      id: person.id,
      name: person.name,
      you: person.you,
      host: person.host,
      active: person.status !== 'away',
    })),
    get people() {
      input.onPeopleRead?.();
      return input.people;
    },
    hostOffline: false,
    status: 'ready',
    onBack: noop,
    backLabel: undefined,
    onMembers: input.onPeople ?? noop,
    onActivity: input.onActivity ?? noop,
    activity: null,
    onSettings: input.role === 'host' ? (input.onSettings ?? noop) : undefined,
    onMinimize: noop,
    onLeave: noop,
    onStop: input.role === 'host' ? noop : undefined,
    onPersonAction: noop,
    personCapabilities: [],
    testIds: {
      back: Handles.spaceBackToSpaces,
      title: Handles.spaceTitle,
      people: Handles.spaceMembersButton,
      activity: Handles.spaceActivityButton,
      settings: Handles.spaceSettings,
      minimize: Handles.spaceClose,
      leave: Handles.spaceLeave,
      stop: Handles.spaceStop,
    },
  };
}

function mount(input: {
  role: Viewpoint;
  people: readonly SpaceShellPerson[];
  onPeopleRead?: () => void;
  width?: number;
  following?: () => boolean;
  offline?: () => boolean;
  preloadMenu?: () => Promise<unknown>;
  onSelectGame?: (id: string) => void;
  onSelectAction?: (game: string, screen: string) => void;
  onSettings?: () => void;
  onPeople?: () => void;
  onActivity?: () => void;
  frame?: FramePort;
  time?: ReturnType<typeof createHarnessClock>;
}): HTMLElement {
  const time = input.time ?? createHarnessClock();
  const preloadMenu = input.preloadMenu;
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers} frame={input.frame}>
      <TaskContext viewport={{ width: input.width ?? 390, height: 844 }}>
        <VisitSession access={input.following?.() ? 'following' : 'active'}>
          <SpaceScreenChromeValueProvider value={chrome(input)}>
            <SpaceScreenFrame>
              <SpaceHomeScreenView
                offline={input.offline?.()}
                games={
                  preloadMenu === undefined
                    ? GAMES
                    : GAMES.map((game) => ({
                        ...game,
                        preloadMenu,
                      }))
                }
                can={{
                  chooseGame: input.role === 'host',
                  setUpGame: input.role === 'host',
                  managePeople: input.role === 'host',
                }}
                onSelectGame={input.onSelectGame ?? noop}
                onSelectAction={input.onSelectAction}
              />
            </SpaceScreenFrame>
          </SpaceScreenChromeValueProvider>
        </VisitSession>
      </TaskContext>
    </ClockProvider>
  ));
  return container;
}

const you = (person: SpaceShellPerson): SpaceShellPerson => ({
  ...person,
  you: true,
});

test('the screen is the catalogue template and launcher, in one shell', () => {
  const container = mount({ role: 'host', people: [you(AVERY)] });
  expect(
    container.querySelectorAll('[data-component="SpaceStageTemplate"]')
  ).toHaveLength(1);
  expect(
    container.querySelectorAll('[data-component="SpaceLauncher"]')
  ).toHaveLength(1);
  expect(screen.getAllByTestId(Handles.spaceTitle)).toHaveLength(1);
  expect(screen.getByTestId(Handles.spaceTitle).textContent).toBe(
    'Friday game night'
  );
  expect(
    container.querySelector('[data-component="MainMenuScreen"]')
  ).toBeNull();
  expect(screen.queryByText('Pick a game to play.')).toBeNull();
});

test('picking a game uses the participant count without building portraits', () => {
  const onSelectGame = mock();
  const onPeopleRead = mock();
  mount({ role: 'host', people: [you(AVERY)], onSelectGame, onPeopleRead });
  expect(screen.getByText('Pick a game')).toBeTruthy();
  fireEvent.click(screen.getByTestId(Handles.gameMenu('example-cards')));
  expect(onSelectGame).toHaveBeenCalledWith('example-cards');
  expect(onPeopleRead).not.toHaveBeenCalled();
});

test('with more people here than a game seats, the host still picks it', () => {
  const onSelectGame = mock();
  mount({ role: 'host', people: [you(AVERY), ...GUESTS], onSelectGame });
  for (const id of ['example-board', 'example-puzzle']) {
    const tile = screen.getByTestId(Handles.gameMenu(id));
    expect(tile.getAttribute('data-dimmed')).toBe('false');
    fireEvent.click(tile);
    expect(onSelectGame).toHaveBeenLastCalledWith(id);
  }
});

// regression: space-guest-invited-to-pick-game
test('a guest is told the host is choosing, and is not invited to pick', () => {
  for (const guests of [GUESTS.slice(0, 1), GUESTS]) {
    const onSelectGame = mock();
    const [me, ...others] = guests;
    if (me === undefined) throw new Error('a guest is needed');
    mount({ role: 'guest', people: [AVERY, you(me), ...others], onSelectGame });
    const told = screen.getByTestId(Handles.spaceHostChoosesGame);
    expect(told.textContent).toBe('avery is choosing a game');
    expect(screen.queryByText(/^Pick a game/)).toBeNull();
    expect(screen.queryByText(/suggest/i)).toBeNull();
    const tile = screen.getByTestId(Handles.gameMenu('example-board'));
    expect(tile.getAttribute('aria-disabled')).toBe('true');
    expect(tile).not.toHaveAttribute('aria-pressed');
    expect(tile).toHaveAttribute('tabindex', '-1');
    fireEvent.click(tile);
    expect(onSelectGame).not.toHaveBeenCalled();
    cleanup();
  }
});

// regression: game-chooser-hides-the-room
// regression: space-desktop-members-only-in-header
// regression: who-is-here-lone-person-row
// regression: game-chooser-faces-cropped-to-slivers
// regression: space-games-header-repeats-faces
test('who is here is the top bar\u2019s first action, never a row of faces, at any width', () => {
  for (const width of [390, 1440]) {
    const onPeople = mock();
    const container = mount({
      role: 'guest',
      people: [
        AVERY,
        ...GUESTS.map((guest, i) => (i === 0 ? you(guest) : guest)),
      ],
      width,
      onPeople,
    });
    expect(
      container.querySelectorAll('[data-component="SpacePeopleRow"]')
    ).toHaveLength(0);
    expect(
      container.querySelectorAll('[data-component="SpacePersonCell"]')
    ).toHaveLength(0);
    expect(
      container.querySelector('[data-component="AvatarGroup"]')
    ).toBeNull();
    const people = screen.getByTestId(Handles.spaceMembersButton);
    expect(people.closest('[data-space-row="tools"]')).not.toBeNull();
    fireEvent.click(people);
    expect(onPeople).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('avery is choosing a game');
    cleanup();
  }
});

// regression: space-activity-hidden-until-game
test('Activity is in the top bar from the launcher on, drawn like People', () => {
  for (const width of [390, 1440]) {
    const onActivity = mock();
    mount({ role: 'host', people: [you(AVERY)], width, onActivity });
    const activity = screen.getByTestId(Handles.spaceActivityButton);
    expect(activity.closest('[data-space-row="tools"]')).not.toBeNull();
    fireEvent.click(activity);
    expect(onActivity).toHaveBeenCalledTimes(1);
    if (width === 1440) {
      const people = screen.getByTestId(Handles.spaceMembersButton);
      for (const attr of ['data-component', 'data-intent', 'data-variant']) {
        expect(activity.getAttribute(attr)).toBe(people.getAttribute(attr));
      }
      expect(activity.getAttribute('data-component')).toBe('Button');
      expect(activity.textContent).toContain('Activity');
    }
    cleanup();
  }
});

// regression: space-games-no-visible-invite
test('Settings opens the space administration for its host', () => {
  const onSettings = mock();
  mount({ role: 'host', people: [you(AVERY)], onSettings });
  fireEvent.click(screen.getByTestId(Handles.spaceSettings));
  expect(onSettings).toHaveBeenCalledTimes(1);
});

// regression: space-seats-explained-twice
// regression: game-list-watch-rule-unclear
// regression: space-game-list-repeats-spectator-rule
test('each tile says how many play and how many watch, once', () => {
  const container = mount({ role: 'host', people: [you(AVERY), ...GUESTS] });
  const textOrEmpty = (value: string | null): string => value ?? '';
  const text = textOrEmpty(container.textContent);
  expect(text).toContain('Pick a game');
  expect(text).not.toMatch(/Pick a game for \d+ players/);
  expect(text).not.toMatch(/others watch|everyone else here/);
  const marks = GAMES.map((game) =>
    textOrEmpty(screen.getByTestId(Handles.gameMenu(game.id)).textContent)
  );
  expect(marks).toEqual([
    'Chess2 players · 3 watching',
    'Hearts4 players · 1 watching',
    'Light Cycles4 players · 1 watching',
    'NumberlinkSolo · 4 watching',
  ]);
});

test('space home shows who is in the space with active or idle status and never instructs picking an N-player game', () => {
  const onPeople = mock();
  const container = mount({
    role: 'host',
    people: [
      you(AVERY),
      { id: 'sam', kind: 'person', name: 'sam' },
      { id: 'jo', kind: 'person', name: 'jo', status: 'away' },
    ],
    onPeople,
  });
  expect(screen.getByRole('heading', { name: 'Pick a game' })).toBeTruthy();
  expect(container.textContent).not.toMatch(/Pick a game for \d+ players/);

  const presence = screen.getByRole('region', { name: 'In this space' });
  const averyChip = presence.querySelector('[data-member="avery"]');
  const samChip = presence.querySelector('[data-member="sam"]');
  const joChip = presence.querySelector('[data-member="jo"]');

  expect(averyChip?.getAttribute('data-activity')).toBe('active');
  expect(averyChip?.textContent).toContain('You');
  expect(averyChip?.textContent).toContain('Active');

  expect(samChip?.getAttribute('data-activity')).toBe('active');
  expect(samChip?.textContent).toContain('sam');
  expect(samChip?.textContent).toContain('Active');

  expect(joChip?.getAttribute('data-activity')).toBe('idle');
  expect(joChip?.textContent).toContain('jo');
  expect(joChip?.textContent).toContain('Idle');

  const openPeople = presence.querySelector('button');
  if (openPeople === null) throw new Error('expected presence button');
  fireEvent.click(openPeople);
  expect(onPeople).toHaveBeenCalledTimes(1);
});

test('a waiting guest reads every game\u2019s count as the host\u2019s tile says it', () => {
  const room = (role: Viewpoint): string[] => {
    const [guest, ...rest] = GUESTS.slice(0, 2);
    if (guest === undefined) throw new Error('a guest is needed');
    const people =
      role === 'host'
        ? [you(AVERY), guest, ...rest]
        : [AVERY, you(guest), ...rest];
    mount({ role, people });
    const textOrEmpty = (value: string | null): string => value ?? '';
    const marks = GAMES.map((game) =>
      textOrEmpty(screen.getByTestId(Handles.gameMenu(game.id)).textContent)
    );
    cleanup();
    return marks;
  };
  expect(room('guest')).toEqual(room('host'));
});

test('the space stories show one tile per game with all supported seat counts', () => {
  const games = spaceLauncherGames(LAUNCHER_GAMES);
  expect(games).toHaveLength(10);
  const tiles = new Map(games.map((game) => [game.key, game]));
  expect(tiles.size).toBe(games.length);
  expect(tiles.get(launcherKey('Light Cycles'))?.players.counts).toEqual([
    2, 3, 4,
  ]);
  expect(tiles.get(launcherKey('Hearts'))?.name).toBe('Hearts');
});

test('each registered game becomes one launcher tile with its harness handle', () => {
  expect(spaceLauncherGames(GAMES).map((game) => game.testId)).toEqual(
    GAMES.map((game) => Handles.gameMenu(game.id))
  );
  expect(spaceLauncherGames([{ id: 'x', title: 'X', bots: false }])).toEqual([
    {
      key: 'x',
      name: 'X',
      players: { counts: [1], bots: false },
      testId: Handles.gameMenu('x'),
    },
  ]);
});

test('a game with several modes is one tile that opens its own mode', () => {
  const mode = (id: string, players: number, name: string) => ({
    id,
    title: `Trails ${name}`,
    players,
    bots: true,
    family: 'trails',
    mode: { game: 'Trails' },
  });
  const tiles = spaceLauncherGames([
    {
      id: 'draughts',
      title: 'Draughts',
      players: 2,
      bots: true,
    },
    mode('trails', 2, 'Duel'),
    mode('trails-4', 4, 'Quad'),
    mode('trails-3', 3, 'Trio'),
  ]);
  expect(tiles.map((tile) => [tile.key, tile.name, tile.players])).toEqual([
    ['draughts', 'Draughts', { counts: [2], bots: true }],
    ['trails', 'Trails', { counts: [2, 3, 4], bots: true }],
  ]);
  expect(tiles[1]?.testId).toBe(Handles.gameMenu('trails'));
});

test('while choosing, the host is choosing, the rest watch, the quiet stay away', () => {
  expect(
    spaceHomePeople([
      AVERY,
      { id: 'sam', kind: 'person', name: 'sam' },
      { id: 'jo', kind: 'person', name: 'jo', status: 'away' },
    ]).map((person) => person.status)
  ).toEqual(['choosing', 'watching', 'away']);
});

test('preparing a game on touch or focus leaves the room on the launcher', () => {
  const preloadMenu = mock(() => Promise.resolve());
  const onSelectGame = mock();
  mount({ role: 'host', people: [you(AVERY)], preloadMenu, onSelectGame });
  const tile = screen.getByTestId(Handles.gameMenu('example-board'));
  fireEvent.pointerDown(tile);
  expect(preloadMenu).toHaveBeenCalledTimes(1);
  fireEvent.focus(tile);
  expect(preloadMenu).toHaveBeenCalledTimes(2);
  expect(onSelectGame).not.toHaveBeenCalled();
  fireEvent.click(tile);
  expect(onSelectGame).toHaveBeenCalledWith('example-board');
});

// regression: game-opened-inside-the-tap-that-chose-it
test('a tapped game shows it is opening before its screen is built', () => {
  const time = createHarnessClock();
  const painted = paintedFrame();
  const onSelectGame = mock();
  mount({
    role: 'host',
    people: [you(AVERY)],
    onSelectGame,
    frame: painted.port,
    time,
  });
  const tile = screen.getByTestId(Handles.gameMenu('example-cards'));

  fireEvent.click(tile);

  expect(tile.getAttribute('aria-busy')).toBe('true');
  expect(
    screen
      .getByTestId(Handles.gameMenu('example-board'))
      .getAttribute('aria-busy')
  ).toBeNull();
  expect(onSelectGame).not.toHaveBeenCalled();

  painted.paint();
  time.clock.advance(0);

  expect(onSelectGame).toHaveBeenCalledTimes(1);
  expect(onSelectGame).toHaveBeenCalledWith('example-cards');
  expect(tile.getAttribute('aria-busy')).toBeNull();
});

test('a tapped shortcut shows it is opening before its screen is built', () => {
  const time = createHarnessClock();
  const painted = paintedFrame();
  const onSelectAction = mock();
  mount({
    role: 'host',
    people: [you(AVERY)],
    onSelectAction,
    frame: painted.port,
    time,
  });
  const shortcut = screen
    .getByTestId(SPACE_QUICK_ACTIONS_TEST_ID)
    .querySelector('button');
  if (shortcut === null) throw new Error('the host is offered no shortcut');

  fireEvent.click(shortcut);

  expect(shortcut.getAttribute('aria-busy')).toBe('true');
  expect(onSelectAction).not.toHaveBeenCalled();

  painted.paint();
  time.clock.advance(0);

  expect(onSelectAction).toHaveBeenCalledTimes(1);
});

test.each(['game', 'shortcut'])(
  'a handoff while opening a %s cancels the choice and preserves the launcher',
  (kind) => {
    const time = createHarnessClock();
    const painted = paintedFrame();
    const [following, setFollowing] = createSignal(false);
    const select = mock();
    const prepare = mock(() => Promise.resolve());
    mount({
      role: 'host',
      people: [you(AVERY)],
      onSelectGame: select,
      onSelectAction: select,
      preloadMenu: prepare,
      following,
      frame: painted.port,
      time,
    });
    const tile = screen.getByTestId(Handles.gameMenu('example-cards'));
    const shortcut = screen
      .getByTestId(SPACE_QUICK_ACTIONS_TEST_ID)
      .querySelector('button');
    if (!shortcut) throw new Error('missing shortcut');
    const target = kind === 'game' ? tile : shortcut;
    fireEvent.click(target);
    expect(target).toHaveAttribute('aria-busy', 'true');
    setFollowing(true);
    flush();
    painted.paint();
    time.clock.advance(0);
    expect(select).not.toHaveBeenCalled();
    for (const control of [tile, shortcut]) {
      expect(control).toHaveAttribute('aria-disabled', 'true');
      fireEvent.focus(control);
    }
    expect(prepare).not.toHaveBeenCalled();
    setFollowing(false);
    flush();
    expect(target).toBeInTheDocument();
    expect(target).not.toHaveAttribute('aria-disabled');
    fireEvent.click(target);
    painted.paint();
    time.clock.advance(0);
    expect(select).toHaveBeenCalledTimes(1);
  }
);

test('losing connectivity between a shortcut press and the next paint keeps the host on local choices', () => {
  const time = createHarnessClock();
  const painted = paintedFrame();
  const [offline, setOffline] = createSignal(false);
  const select = mock();
  mount({
    role: 'host',
    people: [you(AVERY), ...GUESTS],
    onSelectAction: select,
    offline,
    frame: painted.port,
    time,
  });
  const friends = screen.getByRole('button', { name: /Hearts With friends/ });
  fireEvent.click(friends);
  setOffline(true);
  flush();
  painted.paint();
  time.clock.advance(0);
  expect(select).not.toHaveBeenCalled();
  expect(friends).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Hearts Vs bots/ }));
  painted.paint();
  time.clock.advance(0);
  expect(select).toHaveBeenCalledWith('example-cards', 'vs-bot');
});
