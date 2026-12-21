import {
  CONNECT_FOUR_PRESENTATION,
  CONNECT_FOUR_RULES,
} from '@libs/game-session-client-ts/connect-four-story-game.example';
import { StorySetupBoard } from '@libs/game-session-client-ts/game-session-setup-board.example';
import {
  CardTable,
  type CardTableHandCard,
  type CardTablePosition,
} from '@pkgs/game-board-ui-client-ts/card-table';
import { useParticipant } from '@pkgs/game-ui-client-ts/participants';
import { games } from '@pkgs/game-ui-client-ts/testing/examples/game-ids';
import {
  boardOnly,
  fixedPlayers,
  standardSeats,
  standingsFromWinner,
} from '@pkgs/turn-game-shared-ts/game-frame';
import type {
  GameBoardProps,
  GamePresentation,
} from '@pkgs/turn-game-shared-ts/game-presentation';
import {
  createTurnGames,
  GAME_SIDES,
  type GameRules,
  type GameSide,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';

/** Battleship before its first shot: both fleets are still being placed. */
export const FLEET_START = 'battleship:start';
const FLEET_SIZE = 7;

const placed = (setup: string | null): number => Number(setup ?? '0');

const FLEET_RULES: GameRules = {
  id: games.battleship,
  initial: () => FLEET_START,
  recognizes: (position) => position === FLEET_START,
  setup: {
    accept: (setup) => (placed(setup) === FLEET_SIZE ? setup : null),
    random: () => String(FLEET_SIZE),
    resolve: () => null,
  },
  play: () => null,
  replay: () => FLEET_START,
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const FLEET_PRESENTATION: GamePresentation<JSX.Element> = {
  id: games.battleship,
  name: () => 'Battleship',
  canFlip: false,
  Board: (props) => <StorySetupBoard placed={placed(props.setup)} locked />,
  SetupBoard: (props) => (
    <StorySetupBoard placed={placed(props.setup)} locked={props.locked} />
  ),
  sideLabel: (side) => (side === 'white' ? 'Blue' : 'Red'),
  endingDescription: () => undefined,
  endingLabel: String,
  cues: () => [],
  frame: {
    drawOffers: true,
    players: fixedPlayers(2),
    options: [],
    seats: standardSeats(),
    createBoard: boardOnly((props) => (
      <StorySetupBoard placed={placed(props.setup)} locked />
    )),
    turnStatus: () => null,
    result: (_position, winner) => ({
      scoreLabel: null,
      standings: standingsFromWinner(winner, ['white', 'black']),
    }),
  },
};

/** Hearts part-way through a round, with black to lead the next trick. */
export const HEARTS_ROUND = 'hearts:round-3';

const PLACES: Readonly<Record<GameSide, CardTablePosition>> = {
  white: 'bottom',
  black: 'left',
  red: 'top',
  blue: 'right',
};

const POINTS: Readonly<Record<GameSide, string>> = {
  white: '12',
  black: '31',
  red: '8',
  blue: '27',
};

const SEATS: Readonly<Record<GameSide, string>> = {
  white: 'South',
  black: 'West',
  red: 'North',
  blue: 'East',
};

const HAND: readonly CardTableHandCard[] = (
  [
    { id: '2C', rank: '2', suit: 'clubs', label: 'Two of clubs' },
    { id: 'QS', rank: 'Q', suit: 'spades', label: 'Queen of spades' },
    { id: 'KH', rank: 'K', suit: 'hearts', label: 'King of hearts' },
  ] as const
).map((card) => ({
  ...card,
  suitName: card.suit,
  enabled: false,
  selected: null,
}));

function HeartsTable(props: GameBoardProps): JSX.Element {
  const player = useParticipant();
  const hand = createMemo(() => (props.hand === null ? [] : HAND));
  return (
    <CardTable
      label="Card table"
      testId={props.testId}
      center=""
      trick
      hand={hand()}
      handLabel="Your hand"
      cardTestId={(id) => `${props.testId}-card-${id}`}
      onCard={() => undefined}
      seats={GAME_SIDES.map((side) => {
        const seated = player?.(side);
        return {
          position: PLACES[side],
          name: seated?.name ?? SEATS[side],
          facts: ['3 cards'],
          active: side === 'black',
          played: null,
          testId: `${props.testId}-${side}`,
          player: seated?.content,
        };
      })}
    />
  );
}

const HEARTS_RULES: GameRules = {
  id: games.hearts,
  sides: GAME_SIDES,
  initial: () => HEARTS_ROUND,
  recognizes: (position) => position === HEARTS_ROUND,
  play: () => null,
  replay: () => HEARTS_ROUND,
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const HEARTS_PRESENTATION: GamePresentation<JSX.Element> = {
  id: games.hearts,
  name: () => 'Hearts',
  canFlip: false,
  Board: HeartsTable,
  sideLabel: (side) => SEATS[side],
  endingDescription: () => undefined,
  endingLabel: String,
  cues: () => [],
  frame: {
    drawOffers: true,
    players: fixedPlayers(4),
    playfield: 'card-table',
    options: [],
    seats: {
      stat: (_position, side) => ({ label: 'Points', value: POINTS[side] }),
      facts: () => ['3 cards'],
      out: () => false,
    },
    createBoard: boardOnly(HeartsTable),
    turnStatus: (_position, _viewer, _committed, nameOf) =>
      `${nameOf('black') ?? SEATS.black} leads the next trick.`,
    result: (_position, winner) => ({
      scoreLabel: 'Points',
      standings: standingsFromWinner(winner, GAME_SIDES),
    }),
  },
};

export const MATCH_GAMES = createTurnGames([
  {
    rules: CONNECT_FOUR_RULES,
    capabilities: {
      history: {
        record: (position) =>
          CONNECT_FOUR_RULES.moves(position, '', [])
            .map((move) => move.label)
            .join('\n'),
      },
    },
  },
  { rules: FLEET_RULES, capabilities: { history: { record: String } } },
  { rules: HEARTS_RULES, capabilities: { history: { record: String } } },
]);

export const MATCH_PRESENTATIONS = [
  CONNECT_FOUR_PRESENTATION,
  FLEET_PRESENTATION,
  HEARTS_PRESENTATION,
];
