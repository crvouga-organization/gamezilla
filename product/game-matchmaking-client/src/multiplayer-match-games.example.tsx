import {
  CONNECT_FOUR_PRESENTATION,
  CONNECT_FOUR_RULES,
} from '@product/game-session-client/connect-four-story-game.example';
import { StoryRoundTable } from '@product/game-session-client/game-session-round-table.example';
import { StorySetupBoard } from '@product/game-session-client/game-session-setup-board.example';
import { games } from '@platform/game-ui-client/testing/examples/game-ids';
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
import type { JSX } from '@solidjs/web';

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

export const HEARTS_ROUND = 'hearts:round-3';
export const HEARTS_FINISHED = 'hearts:finished';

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

const TableCentre = (): JSX.Element => <StoryRoundTable moves={[]} />;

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
  canFlip: false,
  Board: TableCentre,
  sideLabel: (side) => SEATS[side],
  endingDescription: (reason) =>
    reason === 'target score'
      ? 'The table reached its target. The lowest score wins.'
      : undefined,
  endingLabel: String,
  cues: () => [],
  frame: {
    drawOffers: true,
    players: fixedPlayers(4),
    options: [],
    seats: {
      stat: (_position, side) => ({ label: 'Points', value: POINTS[side] }),
      facts: (position) => (position === HEARTS_FINISHED ? [] : ['3 cards']),
      out: () => false,
    },
    createBoard: boardOnly(TableCentre),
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
