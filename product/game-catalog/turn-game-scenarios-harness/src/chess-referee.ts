import { present } from '@platform/assert-shared/present';
import { chessPositionDraw } from '@product/chess-match-shared/chess-rules';
import { chosen, nextPick } from '@product/game-scenarios-harness/draws';
import type { Men, Step } from './chess-men';
import {
  cannotMate,
  captures,
  identityOf,
  inCheck,
  legalSteps,
  menAt,
  moved,
  rightsText,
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
  '5rkr/p1p2p1p/1pnbbnp1/3pp3/3PP3/1PNBBNP1/P1P2P1P/5RKR w HFhf - 0 9 960:0',
  '1r1k1r2/p1p2p1p/1pnbbnp1/3pp3/3PP3/1PNBBNP1/P1P2P1P/1R1K1R2 w FBfb - 0 9 960:279',
  'r3k2r/p1p2p1p/1pnbbnp1/3pp3/3PP3/1PNBBNP1/P1P2P1P/R3K2R w HAha - 0 9 960:518',
  'r3k2r/p1p2p1p/1pnbbnp1/3pp3/3PP3/1PNBBNP1/P1P2P1P/R3K2R w HAha - 0 9 960:692',
  'rkr5/p1p2p1p/1pnbbnp1/3pp3/3PP3/1PNBBNP1/P1P2P1P/RKR5 w CAca - 0 9 960:959',
];
const UNDECIDED: Verdict = { winner: null, reason: null };
const REPETITION = 'repetition';
const FEW_MEN = 2;
const KING_ON_G = 6;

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
    (step) => step.becomes !== '' || captures(men, step)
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

function lostRights(men: Men): readonly string[] {
  const { cells, rights, homes } = men;
  return Object.entries(homes.rooks)
    .filter(([right, rook]) => {
      const isWhite = right === right.toUpperCase();
      return (
        cells[homes.king + (isWhite ? 0 : 56)] !== (isWhite ? 'K' : 'k') ||
        cells[rook] !== (isWhite ? 'R' : 'r')
      );
    })
    .map(([right]) => rightsText(men, sortedRights(`${rights}${right}`)));
}

function wrongStarts(
  { start, rights, homes }: Men,
  clocks: readonly string[]
): readonly string[][] {
  if (start === '') return [];
  const other = homes.king === KING_ON_G ? '960:518' : '960:0';
  const counted = clocks.slice(0, 2);
  return [
    [...counted, '960:960'],
    [...counted, `${start}0000`],
    ...(rights === '' ? [] : [[...counted, other], counted]),
  ];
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
    ...(inCheck(men)
      ? [[rows, men.white ? 'b' : 'w', rights, '-', ...clocks]]
      : []),
    ...lostRights(men).map((claimed) => [rows, turn, claimed, '-', ...clocks]),
    [
      rows,
      turn,
      rights,
      chosen(missedPassings(men), nextPick(pick)),
      ...clocks,
    ],
    ...wrongStarts(men, clocks).map((ends) => [
      rows,
      turn,
      rights,
      '-',
      ...ends,
    ]),
  ];
  return chosen(positions, pick).join(' ');
}

function boardText(
  { cells, white, rights, quiet, start }: Men,
  drawn: string | null
): string {
  return `${cells.join('')} ${white ? 'w' : 'b'} ${rights || '-'} ${String(quiet)} ${start} drawn by ${drawn ?? 'nothing'}`;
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

function flippedRights(rights: string, start: string | undefined): string {
  if (rights === '-') return '-';
  const other = otherColour(rights);
  if (start === undefined) return sortedRights(other);
  return `${other.replace(/[a-z]/g, '')}${other.replace(/[A-Z]/g, '')}`;
}

function flippedPosition(position: string): string {
  const [
    rows = '',
    turn,
    rights = '-',
    passed = '-',
    quiet = '0',
    number = '1',
    start,
  ] = position.split(' ');
  const later = start === undefined ? number : String(Number(number) + 1);
  return [
    otherColour(rows.split('/').reverse().join('/')),
    turn === 'w' ? 'b' : 'w',
    flippedRights(rights, start),
    flippedRank(passed),
    quiet,
    later,
    ...(start === undefined ? [] : [start]),
  ].join(' ');
}

function unplayed(position: string): boolean {
  const [, turn, , , , number, start] = position.split(' ');
  return (
    position === START ||
    (start !== undefined && turn === 'w' && number === '1')
  );
}

export const CHESS_REFEREE: Referee<ChessBoard> = {
  longRun: 12,
  options: ['chess960', 'standard', 'chess960'],
  starts: STARTS,
  open: (position) =>
    reached(menAt(position), unplayed(position) ? [] : null, []),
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
    comparable: (position) => {
      const fields = position.split(' ');
      return [...fields.slice(0, 5), ...fields.slice(6)].join(' ');
    },
  },
};
