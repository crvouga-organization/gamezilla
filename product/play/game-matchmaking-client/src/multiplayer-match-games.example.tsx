import {
  boardOnly,
  fixedPlayers,
  standardSeats,
  standingsFromWinner,
} from '@platform/turn-game-shared/game-frame';
import type { GamePresentation } from '@platform/turn-game-shared/game-presentation';
import {
  createTurnGames,
  GAME_SIDES,
  type GameRules,
  type GameSide,
} from '@platform/turn-game-shared/game-rules';
import {
  CONNECT_FOUR_PRESENTATION,
  CONNECT_FOUR_RULES,
} from '@product/game-session-client/connect-four-story-game.example';
import { StoryRoundTable } from '@product/game-session-client/game-session-round-table.example';
import {
  acceptStoryFleet,
  FLEET_STORY,
  READY_FLEET,
  StoryFleetBoard,
} from '@product/game-session-client/game-session-setup-board.example';
import { games } from '@product/game-ui-client/testing/examples/game-ids';
import type { JSX } from '@solidjs/web';

export const FLEET_START = 'battleship:start';

const FLEET_RULES: GameRules = {
  id: games.battleship,
  initial: () => FLEET_START,
  recognizes: (position) => position === FLEET_START,
  setup: {
    accept: acceptStoryFleet,
    random: () => READY_FLEET,
    resolve: () => null,
  },
  play: () => null,
  replay: () => FLEET_START,
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const FleetBoard: GamePresentation<JSX.Element>['Board'] = (props) => (
  <StoryFleetBoard testId={props.testId} setup={props.setup} locked />
);

const FLEET_PRESENTATION: GamePresentation<JSX.Element> = {
  id: games.battleship,
  name: () => FLEET_STORY.title,
  goal: () => FLEET_STORY.goal,
  canFlip: false,
  Board: FleetBoard,
  SetupBoard: StoryFleetBoard,
  sideLabel: (side) => (side === 'white' ? 'Blue' : 'Red'),
  endingDescription: () => undefined,
  endingLabel: String,
  cues: () => [],
  frame: {
    drawOffers: true,
    players: fixedPlayers(2),
    options: [],
    seats: standardSeats(),
    createBoard: boardOnly(FleetBoard),
    turnStatus: () => null,
    result: (_position, winner) => ({
      scoreLabel: null,
      standings: standingsFromWinner(winner, ['white', 'black']),
    }),
  },
};

export const HEARTS_ROUND = 'hearts:round-3';
export const HEARTS_FINISHED = 'hearts:finished';

const POINTS: Readonly<Record<GameSide, string>> = {
  white: '12',
  black: '17',
  red: '8',
  blue: '15',
};

const FINAL_POINTS: Readonly<Record<GameSide, string>> = {
  white: '22',
  black: '102',
  red: '15',
  blue: '43',
};

const SEATS: Readonly<Record<GameSide, string>> = {
  white: 'South',
  black: 'West',
  red: 'North',
  blue: 'East',
};

const HEARTS_RULES: GameRules = {
  id: games.hearts,
  sides: GAME_SIDES,
  initial: () => HEARTS_ROUND,
  recognizes: (position) =>
    position === HEARTS_ROUND || position === HEARTS_FINISHED,
  play: () => null,
  replay: () => HEARTS_ROUND,
  legal: () => [],
  canWin: () => true,
  moves: () => [],
};

const HEARTS_PRESENTATION: GamePresentation<JSX.Element> = {
  id: games.hearts,
  name: () => 'Hearts',
  goal: () => 'Avoid hearts and the queen of spades. The lowest score wins.',
  canFlip: false,
  Board: StoryRoundTable,
  sideLabel: (side) => SEATS[side],
  endingDescription: (reason) =>
    reason === 'target score'
      ? 'The table reached its target. The lowest score wins.'
      : undefined,
  endingLabel: String,
  cues: () => [],
  frame: {
    playfield: 'card-table',
    drawOffers: true,
    players: fixedPlayers(4),
    options: [],
    seats: {
      stat: (position, side) => ({
        label: 'Points',
        value: (position === HEARTS_FINISHED ? FINAL_POINTS : POINTS)[side],
      }),
      facts: (position) => (position === HEARTS_FINISHED ? [] : ['3 cards']),
      out: () => false,
    },
    createBoard: boardOnly(StoryRoundTable),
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
