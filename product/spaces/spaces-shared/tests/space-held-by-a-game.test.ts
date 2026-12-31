import { expect, test } from 'bun:test';
import { createAttrNamespace } from '@platform/attribute-shared/attribute';
import type { Message } from '@platform/message-shared/message';
import {
  assertRoomModuleName,
  ROOM_ERROR_TYPE,
  type RoomState,
} from '@platform/room-shared/types';
import type { GameDefinition, HeldGame } from '@product/spaces-shared/game';
import {
  GAME_HOME_SCREEN,
  GamesRoomAttr,
  type SelectedGameId,
  SelectGame,
  ShowGameScreen,
} from '@product/spaces-shared/games';
import { createSpaceModule } from '@product/spaces-shared/space-module';

const underWay = createAttrNamespace('held-space-test').textOrNull(
  'under-way',
  (value) => (typeof value === 'string' ? value : null)
);
const BOARD = 'vs-bot';
const NEWER_GAME = 'a-newer-game';
const REFUSED = ROOM_ERROR_TYPE.conflict;

function game(id: string, holds: (running: string) => HeldGame | null) {
  return {
    id,
    commandRouters: [],
    eventRouters: [],
    recoverEffects: () => [],
    holdsSpace: (state) => {
      const running = underWay.from(state);
      return running === null ? null : holds(running);
    },
  } satisfies GameDefinition;
}

const space = createSpaceModule(
  assertRoomModuleName('space'),
  [
    game('race', (running) =>
      running === NEWER_GAME ? { game: null, screen: BOARD } : null
    ),
    game('laps', (running) =>
      running === 'laps' ? { game: 'laps', screen: BOARD } : null
    ),
  ],
  { now: () => 0, random: () => 0, authority: true }
);

function spaceWith(running: string | null, selected: SelectedGameId) {
  return {
    ...space.initial(),
    ...underWay(running),
    ...GamesRoomAttr.selected(selected),
  };
}

function ask(state: RoomState, payload: Message) {
  const result = space.decide(state, { id: 'ask', ts: 0, payload }, 'host');
  if (!result.ok) return result.error.type;
  const next = result.events.reduce(space.reduce, state);
  return [GamesRoomAttr.selected.from(next), GamesRoomAttr.screen.from(next)];
}

test.each([
  ['nothing yet', null],
  ['another game', 'race'],
])(
  'a space that shows %s takes the game already under way, on its board',
  (_shown, selected) => {
    // regression: space-refuses-the-game-under-way
    const state = spaceWith('laps', selected);
    expect(ask(state, SelectGame({ game: 'laps' }))).toEqual(['laps', BOARD]);
  }
);

test('a game under way keeps the space from any other game and from the list', () => {
  const shown = spaceWith('laps', 'laps');
  expect(ask(shown, SelectGame({ game: 'race' }))).toBe(REFUSED);
  expect(ask(shown, SelectGame({ game: null }))).toBe(REFUSED);
  expect(ask(spaceWith('laps', null), SelectGame({ game: 'race' }))).toBe(
    REFUSED
  );
});

test('a game under way is the only one whose board a space shows', () => {
  const shown = spaceWith('laps', 'laps');
  expect(ask(shown, ShowGameScreen({ screen: BOARD }))).toEqual([
    'laps',
    BOARD,
  ]);
  expect(ask(shown, ShowGameScreen({ screen: GAME_HOME_SCREEN }))).toBe(
    REFUSED
  );
});

test('an app older than the game under way keeps the space on it', () => {
  const unknown = spaceWith(NEWER_GAME, NEWER_GAME);
  expect(space.heldGame(unknown)).toEqual({ game: null, screen: BOARD });
  expect(ask(unknown, SelectGame({ game: 'laps' }))).toBe(REFUSED);
  expect(ask(unknown, SelectGame({ game: null }))).toBe(REFUSED);
});

test('a space takes any game once none is under way', () => {
  const free = spaceWith(null, 'laps');
  expect(space.heldGame(free)).toBeNull();
  expect(ask(free, SelectGame({ game: 'race' }))).toEqual([
    'race',
    GAME_HOME_SCREEN,
  ]);
  expect(ask(free, SelectGame({ game: null }))).toEqual([
    null,
    GAME_HOME_SCREEN,
  ]);
});
