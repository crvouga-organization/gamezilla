import { TURN_GAMES } from '@libs/game-scenarios-harness-ts/targets';
import type { TurnHarnessGame } from '@libs/game-session-harness-ts/harness-game';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { KnownDefect } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import { BATTLESHIP_REFEREE } from '../src/battleship-referee';
import { CHESS_REFEREE } from '../src/chess-referee';
import { CONNECT_FOUR_REFEREE } from '../src/connect-four-referee';
import { HEARTS_REFEREE } from '../src/hearts-referee';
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

const COMMON: readonly Mistake[] = [
  ['offers a move twice', OFFERS, faults.OFFERS_A_MOVE_TWICE],
  ['accepts any move', REFUSES, faults.ACCEPTS_ANY_MOVE],
  ['plays another move than the chosen one', BOARD, faults.PLAYS_ANOTHER_MOVE],
  ['never ends', ENDING, faults.NEVER_ENDS],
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
    ['promotes only to a queen', OFFERS, faults.PROMOTES_ONLY_TO_A_QUEEN],
    [
      'keeps the right to castle after a king or rook move',
      BOARD,
      faults.KEEPS_CASTLING_RIGHTS,
    ],
    ['calls a stalemate a win', ENDING, faults.CALLS_STALEMATE_A_WIN],
    [
      'does not count quiet moves of black',
      MIRROR,
      faults.FORGETS_BLACKS_QUIET_MOVES,
    ],
  ]),
];

export const HIDDEN_GAME_DEFECTS: readonly KnownDefect[] = [
  ...mistakesOf('battleship', BATTLESHIP_REFEREE, [
    ['does not tell that a ship has sunk', BOARD, faults.HIDES_A_SINKING],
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

function matchedMistakes(): readonly KnownDefect[] {
  const registered = gameNamed('connect-four');
  const game = refereed(
    registered,
    'a controlled defect',
    CONNECT_FOUR_REFEREE
  );
  const { turnGame } = registered.shared;
  const correct = matchedTarget(game, turnGame);
  const mistakes: readonly Mistake[] = [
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
  return mistakes.map(([name, claim, fault]) => ({
    name: `a server that plays matched Connect Four but ${name}`,
    breaks: `matched-play.${claim}`,
    faulty: matchedTarget(
      game,
      { ...turnGame, rules: fault(turnGame.rules) },
      '@defect'
    ),
    correct,
  }));
}

export const MATCHED_DEFECTS: readonly KnownDefect[] = matchedMistakes();
