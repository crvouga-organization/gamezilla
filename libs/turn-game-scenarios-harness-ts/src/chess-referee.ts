import { chessPositionDraw } from '@libs/chess-rules-shared-ts/chess-rules';
import { chosen, nextPick } from '@libs/game-scenarios-harness-ts/draws';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Men, Step } from './chess-men';
import {
  cannotMate,
  identityOf,
  inCheck,
  legalSteps,
  menAt,
  moved,
  squareName,
  written,
} from './chess-men';
import { numbersBelow } from './counting';
import type { Referee, Verdict } from './referee';

type ChessBoard = {
  readonly men: Men;
  readonly steps: readonly Step[];
  readonly seen: readonly string[] | null;
  readonly made: readonly Step[];
  readonly verdict: Verdict;
};

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const STARTS = [
  START,
  START,
  'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
  'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
  'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
  '8/PPP4k/8/8/8/8/4Kppp/8 w - - 0 1',
  '8/8/8/4k3/8/8/3QK3/8 w - - 0 1',
  '7k/8/5K2/6Q1/8/8/8/8 w - - 0 1',
  '8/8/8/4k3/8/8/3RK3/8 w - - 95 80',
  '7k/8/5K2/6Q1/8/8/8/8 w - - 99 90',
  '8/8/8/4k3/8/4K3/4P3/8 w - - 0 1',
  '8/8/4k3/3b4/8/3B4/2N1K3/8 w - - 0 1',
  'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1',
] as const;
const UNDECIDED: Verdict = { winner: null, reason: null };
const REPETITION = 'repetition';
const FEW_MEN = 2;

function judge(
  men: Men,
  steps: readonly Step[],
  seen: readonly string[] | null
): Verdict {
  const drawn = (reason: string): Verdict => ({ winner: 'draw', reason });
  if (steps.length === 0)
    return inCheck(men)
      ? { winner: men.white ? 'black' : 'white', reason: 'checkmate' }
      : drawn('stalemate');
  if (cannotMate(men)) return drawn('insufficient material');
  if (
    seen !== null &&
    seen.filter((earlier) => earlier === seen.at(-1)).length >= 3
  )
    return drawn(REPETITION);
  return men.quiet >= 100 ? drawn('fifty moves') : UNDECIDED;
}

function reached(
  men: Men,
  before: readonly string[] | null,
  made: readonly Step[]
): ChessBoard {
  const steps = legalSteps(men);
  const seen = before === null ? null : [...before, identityOf(men, steps)];
  return { men, steps, seen, made, verdict: judge(men, steps, seen) };
}

function stepFor({ steps }: ChessBoard, action: string): Step | undefined {
  return steps.find((step) => written(step) === action);
}

function endingSteps({ men, steps }: ChessBoard): readonly Step[] {
  const others = men.cells.filter((man) =>
    men.white ? /[a-z]/.test(man) : /[A-Z]/.test(man)
  );
  return steps.filter((step) => {
    const after = moved(men, step);
    return (
      (others.length <= FEW_MEN || inCheck(after)) &&
      legalSteps(after).length === 0
    );
  });
}

function nearer(board: ChessBoard, pick: number): string | null {
  const { men, steps } = board;
  const ending = endingSteps(board);
  if (ending.length > 0) return written(chosen(ending, pick));
  const forcing = steps.filter(
    ({ to, becomes }) => becomes !== '' || men.cells[to] !== '.'
  );
  return forcing.length === 0 ? null : written(chosen(forcing, pick));
}

function idle({ men, steps, made }: ChessBoard): string {
  const mine = made.at(-2);
  const quiet = steps.filter(
    ({ from, to }) =>
      men.cells[to] === '.' && men.cells[from]?.toLowerCase() !== 'p'
  );
  const back = quiet.find(
    ({ from, to }) => from === mine?.to && to === mine.from
  );
  return written(present(back ?? quiet[0] ?? steps[0], 'a legal move'));
}

function candidate({ men, steps }: ChessBoard, pick: number): string {
  const roll = nextPick(pick);
  if (roll % 3 === 0 && steps.length > 0) return written(chosen(steps, pick));
  const from = chosen(
    men.cells.flatMap((man, square) => (man === '.' ? [] : [square])),
    pick
  );
  const to = nextPick(roll) % 64;
  return written({ from, to, becomes: roll % 7 === 0 ? 'q' : '' });
}

const HOMES = [
  { right: 'K', king: 4, rook: 7 },
  { right: 'Q', king: 4, rook: 0 },
  { right: 'k', king: 60, rook: 63 },
  { right: 'q', king: 60, rook: 56 },
] as const;

function lostRights({ cells, rights }: Men): readonly string[] {
  return HOMES.filter(({ right, king, rook }) => {
    const isWhite = right === right.toUpperCase();
    return (
      cells[king] !== (isWhite ? 'K' : 'k') ||
      cells[rook] !== (isWhite ? 'R' : 'r')
    );
  }).map(({ right }) => sortedRights(`${rights}${right}`));
}

function missedPassings({ cells, white, quiet }: Men): readonly string[] {
  const passed = white ? 40 : 16;
  const up = white ? 8 : -8;
  const files = numbersBelow(8).map((file) => passed + file);
  const passable = files.filter(
    (square) =>
      cells[square - up] === (white ? 'p' : 'P') &&
      cells[square] === '.' &&
      cells[square + up] === '.'
  );
  if (quiet > 0 && passable.length > 0) return passable.map(squareName);
  return files.filter((square) => !passable.includes(square)).map(squareName);
}

function impossible(
  { men }: ChessBoard,
  position: string,
  pick: number
): string {
  const [rows, , rights, , ...clocks] = position.split(' ');
  const turn = men.white ? 'w' : 'b';
  const positions = [
    ...(inCheck(men) ? [[rows, men.white ? 'b' : 'w', rights, '-']] : []),
    ...lostRights(men).map((claimed) => [rows, turn, claimed, '-']),
    [rows, turn, rights, chosen(missedPassings(men), nextPick(pick))],
  ];
  return [...chosen(positions, pick), ...clocks].join(' ');
}

function boardText(
  { cells, white, rights, quiet }: Men,
  drawn: string | null
): string {
  return `${cells.join('')} ${white ? 'w' : 'b'} ${rights || '-'} ${String(quiet)} drawn by ${drawn ?? 'nothing'}`;
}

function drawIn({ men, steps }: ChessBoard): string | null {
  const { winner, reason } = judge(men, steps, null);
  return winner === 'draw' ? reason : null;
}

function otherColour(text: string): string {
  return text.replace(/[a-z]/gi, (letter) =>
    letter === letter.toUpperCase()
      ? letter.toLowerCase()
      : letter.toUpperCase()
  );
}

function flippedRank(name: string): string {
  return name.replace(/[1-8]/g, (rank) => String(9 - Number(rank)));
}

function sortedRights(rights: string): string {
  return ['K', 'Q', 'k', 'q']
    .filter((right) => rights.includes(right))
    .join('');
}

function flippedPosition(position: string): string {
  const [rows = '', turn, rights = '-', passed = '-', ...clocks] =
    position.split(' ');
  return [
    otherColour(rows.split('/').reverse().join('/')),
    turn === 'w' ? 'b' : 'w',
    rights === '-' ? '-' : sortedRights(otherColour(rights)),
    flippedRank(passed),
    ...clocks,
  ].join(' ');
}

export const CHESS_REFEREE: Referee<ChessBoard> = {
  longRun: 12,
  options: [],
  starts: STARTS,
  open: (position) =>
    reached(menAt(position), position === START ? [] : null, []),
  allows: (board, action) =>
    board.verdict.winner === null && stepFor(board, action) !== undefined,
  legal: ({ steps, verdict }) =>
    verdict.winner === null || verdict.reason === REPETITION
      ? steps.map(written)
      : [],
  play: (board, action) => {
    const step = present(stepFor(board, action), 'a legal move');
    return reached(moved(board.men, step), board.seen, [...board.made, step]);
  },
  idle,
  nearer,
  candidate,
  turn: ({ men }) => (men.white ? 'white' : 'black'),
  verdict: ({ verdict }) => verdict,
  board: (board) => boardText(board.men, drawIn(board)),
  shown: (position) => boardText(menAt(position), chessPositionDraw(position)),
  checksHistory: true,
  strange: impossible,
  mirror: {
    position: flippedPosition,
    action: flippedRank,
    winner: (winner) =>
      winner === 'white' ? 'black' : winner === 'black' ? 'white' : winner,
    comparable: (position) => position.split(' ').slice(0, 5).join(' '),
  },
};
