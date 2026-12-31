import { present } from '@platform/assert-shared/present';
import type { KnownDefect } from '@platform/exploratory-testing-shared/exploratory-suite';
import { playMultiplayerMove } from '@product/game-matchmaking-shared/game';
import { TURN_GAMES } from '@product/game-scenarios-harness/targets';
import type { TurnHarnessGame } from '@product/game-session-harness/harness-game';
import { penaltyPointsTaken } from '@product/hearts-shared/hearts-tricks';
import { takenPoints } from '@product/hearts-shared/scoring';
import { BATTLESHIP_REFEREE } from '../src/battleship-referee';
import { CHESS_REFEREE } from '../src/chess-referee';
import { CONNECT_FOUR_REFEREE } from '../src/connect-four-referee';
import { HEARTS_REFEREE, tableShown } from '../src/hearts-referee';
import { matchedTarget } from '../src/matched-target';
import { TWO_SIDED_QUORIDOR_REFEREE } from '../src/quoridor-referee';
import type { Referee } from '../src/referee';
import { refereeTarget } from '../src/referee-target';
import { refereed } from '../src/targets';
import { WORD_TILES_REFEREE } from '../src/word-tiles-referee';
import type { Fault } from './rules-faults';
import * as faults from './rules-faults';

type Mistake = readonly [name: string, claim: string, fault: Fault];

const OFFERS = 'offers-exactly-the-legal-moves';
const REFUSES = 'refuses-moves-the-rules-forbid';
const BOARD = 'moves-change-the-board-as-the-rules-say';
const ENDING = 'ends-as-the-rules-say';
const MIRROR = 'mirrored-moves-mirror-the-result';
const RECORDS = 'refuses-records-that-break-the-rules';
const POSITIONS = 'refuses-positions-the-game-cannot-have';
const PREPARATION = 'accepts-exactly-the-preparations-the-rules-allow';

const COMMON: readonly Mistake[] = [
  ['offers a move twice', OFFERS, faults.OFFERS_A_MOVE_TWICE],
  ['accepts any move', REFUSES, faults.ACCEPTS_ANY_MOVE],
  ['plays another move than the chosen one', BOARD, faults.PLAYS_ANOTHER_MOVE],
  ['never ends', ENDING, faults.NEVER_ENDS],
  [
    'reads over a wrong step of its record',
    RECORDS,
    faults.READS_OVER_A_WRONG_STEP,
  ],
];

const WITH_A_HISTORY: readonly Mistake[] = [
  [
    'believes the history of another position',
    RECORDS,
    faults.BELIEVES_ANY_HISTORY,
  ],
  [
    'takes every text for one of its positions',
    POSITIONS,
    faults.RECOGNIZES_ANY_POSITION,
  ],
];

function gameNamed(id: string): TurnHarnessGame {
  return present(
    TURN_GAMES.find(({ shared }) => shared.id === id),
    `${id} is a registered turn game`
  );
}

function mistakesOf<M>(
  id: string,
  referee: Referee<M>,
  own: readonly Mistake[]
): readonly KnownDefect[] {
  const game = refereed(gameNamed(id), 'a controlled defect', referee);
  const correct = refereeTarget(game);
  return [...COMMON, ...own].map(([name, claim, fault]) => ({
    name: `a game that plays like ${game.name} but ${name}`,
    breaks: `${game.subject}.${claim}`,
    faulty: refereeTarget({ ...game, rules: fault(game.rules) }, '@defect'),
    correct,
  }));
}

export const BOARD_GAME_DEFECTS: readonly KnownDefect[] = [
  ...mistakesOf('connect-four', CONNECT_FOUR_REFEREE, [
    [
      'overlooks four in a row along a diagonal',
      ENDING,
      faults.OVERLOOKS_DIAGONALS,
    ],
    ['shifts discs of the last column', MIRROR, faults.SHIFTS_THE_LAST_COLUMN],
  ]),
  ...mistakesOf('quoridor', TWO_SIDED_QUORIDOR_REFEREE, [
    ...WITH_A_HISTORY,
    ['hides the sideways jump', OFFERS, faults.HIDES_THE_SIDEWAYS_JUMP],
    [
      'refuses walls at the right edge',
      MIRROR,
      faults.REFUSES_WALLS_AT_THE_RIGHT_EDGE,
    ],
  ]),
];

export const CHESS_DEFECTS: readonly KnownDefect[] = [
  ...mistakesOf('chess', CHESS_REFEREE, [
    ...WITH_A_HISTORY,
    ['promotes only to a queen', OFFERS, faults.PROMOTES_ONLY_TO_A_QUEEN],
    [
      'keeps the right to castle after a king or rook move',
      BOARD,
      faults.KEEPS_CASTLING_RIGHTS,
    ],
    [
      'offers no castling in Chess960',
      OFFERS,
      faults.OFFERS_NO_CHESS960_CASTLES,
    ],
    [
      'deals a Chess960 game another start as it goes on',
      BOARD,
      faults.CHANGES_THE_CHESS960_START,
    ],
    ['calls a stalemate a win', ENDING, faults.CALLS_STALEMATE_A_WIN],
    [
      'does not count quiet moves of black',
      MIRROR,
      faults.FORGETS_BLACKS_QUIET_MOVES,
    ],
  ]),
];

function neighbours(points: readonly number[]): readonly number[] {
  return [...points.slice(1), ...points.slice(0, 1)];
}

function misshown<M>(
  id: string,
  referee: Referee<M>,
  mistake: {
    readonly name: string;
    readonly claim: string;
    readonly change: Partial<Referee<M>>;
  }
): KnownDefect {
  const correct = refereed(gameNamed(id), 'a controlled defect', referee);
  const { change, claim, name } = mistake;
  return {
    name: `a game that plays like ${correct.name} but ${name}`,
    breaks: `${correct.subject}.${claim}`,
    faulty: refereeTarget(
      { ...correct, referee: { ...referee, ...change } },
      '@defect'
    ),
    correct: refereeTarget(correct),
  };
}

const { readAfresh } = BATTLESHIP_REFEREE;

export const HIDDEN_GAME_DEFECTS: readonly KnownDefect[] = [
  misshown('hearts', HEARTS_REFEREE, {
    name: 'shows the points of the neighbour during a deal',
    claim: BOARD,
    change: {
      shown: tableShown({
        penalties: (position) => neighbours(penaltyPointsTaken(position)),
        withTheJack: takenPoints,
      }),
    },
  }),
  misshown('battleship', BATTLESHIP_REFEREE, {
    name: 'reads over a wrong step once the server has restarted',
    claim: RECORDS,
    change: {
      readAfresh: (record, position) =>
        readAfresh?.(record, position) ??
        readAfresh?.(record.slice(0, -1), position) ??
        null,
    },
  }),
  ...mistakesOf('battleship', BATTLESHIP_REFEREE, [
    ['does not tell that a ship has sunk', BOARD, faults.HIDES_A_SINKING],
    ['calls every shot possible', REFUSES, faults.CALLS_EVERY_SHOT_POSSIBLE],
    ['believes any sinking', RECORDS, faults.BELIEVES_ANY_SINKING],
    ['accepts any fleet', PREPARATION, faults.ACCEPTS_ANY_FLEET],
  ]),
  ...mistakesOf('hearts', HEARTS_REFEREE, [
    [
      'counts the queen of spades as one point',
      BOARD,
      faults.COUNTS_THE_QUEEN_OF_SPADES_AS_ONE,
    ],
    [
      'charges the player who shot the moon',
      BOARD,
      faults.CHARGES_THE_MOON_SHOOTER,
    ],
  ]),
  ...mistakesOf('word-tiles', WORD_TILES_REFEREE, [
    [
      'forgets the bonus for seven tiles',
      BOARD,
      faults.FORGETS_THE_SEVEN_TILE_BONUS,
    ],
  ]),
];

const MISSING_MOVE: Fault = (rules) => ({
  ...rules,
  moves: (position, history, actions) =>
    rules.moves(position, history, actions).slice(1),
});

const MATCHED_RULES: readonly Mistake[] = [
  [
    'refuses the winning move',
    'accepts-every-legal-move',
    faults.REFUSES_THE_WINNING_MOVE,
  ],
  [
    'lets the loser win',
    'shows-what-the-rules-give',
    faults.LETS_THE_LOSER_WIN,
  ],
  ['accepts any move', 'refuses-wrong-moves', faults.ACCEPTS_ANY_MOVE],
];

function matchedMistakes(): readonly KnownDefect[] {
  const game = FOUR;
  const { turnGame } = FOUR_GAME.shared;
  const correct = matchedTarget(game, turnGame);
  const faultyRules = MATCHED_RULES.map(([name, claim, fault]) => ({
    name: `a server that plays matched Connect Four but ${name}`,
    breaks: `matched-play.${claim}`,
    faulty: matchedTarget(
      game,
      { ...turnGame, rules: fault(turnGame.rules) },
      '@defect'
    ),
    correct,
  }));
  return [
    ...faultyRules,
    {
      name: 'a matched game that advances its revision twice',
      breaks: 'matched-play.one-revision-per-move',
      faulty: matchedTarget(
        game,
        turnGame,
        '@defect',
        (stored, input, games) => {
          const moved = playMultiplayerMove(stored, input, games);
          return {
            ...moved,
            game: { ...moved.game, revision: moved.game.revision + 1 },
          };
        }
      ),
      correct,
    },
    {
      name: 'a matched game that treats a retry as a move on the latest board',
      breaks: 'matched-play.refuses-wrong-moves',
      faulty: matchedTarget(game, turnGame, '@defect', (stored, input, games) =>
        playMultiplayerMove(
          stored,
          { ...input, revision: stored.revision },
          games
        )
      ),
      correct,
    },
  ];
}

const FOUR_GAME = gameNamed('connect-four');
const FOUR = refereed(FOUR_GAME, 'a controlled defect', CONNECT_FOUR_REFEREE);
const TILES_GAME = gameNamed('word-tiles');
const TILES = refereed(TILES_GAME, 'a controlled defect', WORD_TILES_REFEREE);

export const RECORD_DEFECTS: readonly KnownDefect[] = [
  {
    name: 'a game that loses the opening move from a restored record',
    breaks: 'game-record.recovers-after-a-short-read',
    faulty: refereeTarget(
      { ...FOUR, rules: MISSING_MOVE(FOUR.rules) },
      '@defect'
    ),
    correct: refereeTarget(FOUR),
  },
  {
    name: 'a matched game that loses the opening move from the stored record',
    breaks: 'matched-play.keeps-the-game-after-a-retry',
    faulty: matchedTarget(
      FOUR,
      { ...FOUR_GAME.shared.turnGame, rules: MISSING_MOVE(FOUR.rules) },
      '@defect'
    ),
    correct: matchedTarget(FOUR, FOUR_GAME.shared.turnGame),
  },
];

export const MATCHED_DEFECTS: readonly KnownDefect[] = [
  ...matchedMistakes(),
  {
    name: 'a matched game that drops the private deal when saving a move',
    breaks: 'matched-play.keeps-the-game-after-a-retry',
    faulty: matchedTarget(
      TILES,
      TILES_GAME.shared.turnGame,
      '@defect',
      (stored, input, games) => ({
        ...playMultiplayerMove(stored, input, games),
        hidden: null,
      })
    ),
    correct: matchedTarget(TILES, TILES_GAME.shared.turnGame),
  },
];
