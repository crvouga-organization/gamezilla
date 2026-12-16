import { playUci } from '@pkgs/chess-rules-shared-ts/moves';
import type {
  PuzzleQualityFinding,
  PuzzleQualityRule,
} from '@pkgs/turn-game-shared-ts/bundled-puzzle-quality';
import { Chess, type Move } from 'chess.js';
import { CHESS_PUZZLE_THEMES } from './chess-puzzle-themes';

export type ChessPuzzleQualitySample = {
  readonly id: string;
  readonly fen: string;
  readonly moves: readonly string[];
  readonly rating: number;
  readonly ratingDeviation: number;
  readonly popularity: number;
  readonly plays: number;
  readonly themes: readonly string[];
};

export type ChessPuzzleQualityOptions = {
  readonly checkMateInTwo?: boolean;
  readonly checkCalibration?: boolean;
  readonly pinnedIds?: ReadonlySet<string>;
};

export type ChessCatalogQualityOptions = ChessPuzzleQualityOptions & {
  readonly requiredIds?: readonly string[];
  readonly minBandCount?: number;
  readonly maxMateInOneShare?: number;
  readonly requireAllThemes?: boolean;
};

export const CHESS_PUZZLE_QUALITY_RULES: readonly PuzzleQualityRule[] = [
  {
    id: 'CH-UNIQUE-M1',
    pillar: 'uniqueness',
    scope: 'game',
    title: 'Unique mate-in-one solutions',
    requirement:
      'Every final mating turn must allow a single mate-in-one move matching the stored solution.',
    remedy:
      'Exclude puzzles with multiple checkmates in one on the final turn.',
  },
  {
    id: 'CH-NO-MISSED-M1',
    pillar: 'uniqueness',
    scope: 'game',
    title: 'No missed earlier checkmates',
    requirement:
      'No non-final solver turn may permit an immediate mate-in-one.',
    remedy: 'Exclude puzzles allowing an unplayed earlier mate-in-one.',
  },
  {
    id: 'CH-UNIQUE-M2',
    pillar: 'uniqueness',
    scope: 'game',
    title: 'Unique mate-in-two forcing moves',
    requirement:
      'Mate positions with two solver moves left must have a unique forcing move.',
    remedy: 'Exclude mate-in-two lines with alternative forcing moves.',
  },
  {
    id: 'CH-MATE-TAG-CONSISTENT',
    pillar: 'authenticity',
    scope: 'game',
    title: 'Consistent mate tags and final checkmate',
    requirement:
      'Every mate-tagged puzzle must end in checkmate, and every terminal checkmate must carry mate.',
    remedy: 'Align mate theme tags with the terminal position.',
  },
  {
    id: 'CH-RATING-CALIBRATED',
    pillar: 'authenticity',
    scope: 'game',
    title: 'High popularity and settled ratings',
    requirement:
      'Non-pinned catalog puzzles require popularity >= 85, ratingDeviation <= 100, and plays >= 100.',
    remedy: 'Replace low-play or high-RD rows with better-calibrated puzzles.',
  },
  {
    id: 'CH-STRATIFIED-THEMES',
    pillar: 'progression',
    scope: 'game',
    title: 'Unique positions, stratified ratings, and full theme coverage',
    requirement:
      'Catalogs must deduplicate positions, span 400 to 2400+, cap mateIn1 share, and cover all 73 themes.',
    remedy: 'Balance stratified sampling across rating bands and themes.',
  },
];

function uciOf(move: Move): string {
  if (move.san.startsWith('O-O-O')) return `${move.from}c${move.from[1] ?? ''}`;
  if (move.san.startsWith('O-O')) return `${move.from}g${move.from[1] ?? ''}`;
  return `${move.from}${move.to}${move.promotion ?? ''}`;
}

function mateInOneMoves(chess: Chess): string[] {
  return chess
    .moves({ verbose: true })
    .filter((move) => move.san.endsWith('#'))
    .map(uciOf);
}

function hasMateInOne(chess: Chess): boolean {
  const moves = chess.moves();
  for (let i = 0; i < moves.length; i += 1) {
    if (moves[i]?.endsWith('#')) return true;
  }
  return false;
}

function enemyKingSquare(chess: Chess): Move['from'] | undefined {
  const targetColor = chess.turn();
  const board = chess.board();
  for (let r = 0; r < 8; r += 1) {
    const row = board[r];
    if (!row) continue;
    for (let f = 0; f < 8; f += 1) {
      const sq = row[f];
      if (sq && sq.type === 'k' && sq.color === targetColor) return sq.square;
    }
  }
  return undefined;
}

function isForcedAfterReply(chess: Chess, reply: string): boolean {
  if (reply.endsWith('#')) return false;
  chess.move(reply);
  const ok = hasMateInOne(chess);
  chess.undo();
  return ok;
}

function kingRepliesRefuteMateInTwo(
  chess: Chess,
  move: Move,
  tested: Set<string>
): boolean {
  if (move.san.includes('+')) return false;
  const kSq = enemyKingSquare(chess);
  if (kSq === undefined) return false;
  for (const kr of chess.moves({ square: kSq })) {
    tested.add(kr);
    if (!isForcedAfterReply(chess, kr)) return true;
  }
  return false;
}

function allRepliesAllowMateInOne(chess: Chess, move: Move): boolean {
  if (move.san.endsWith('#')) return false;
  const tested = new Set<string>();
  if (kingRepliesRefuteMateInTwo(chess, move, tested)) return false;

  const replies = chess.moves();
  if (replies.length === 0) return false;
  replies.sort(
    (a, b) =>
      Number(b.endsWith('#') || b.includes('+')) -
      Number(a.endsWith('#') || a.includes('+'))
  );
  for (const reply of replies) {
    if (tested.has(reply)) continue;
    if (!isForcedAfterReply(chess, reply)) return false;
  }
  return true;
}

function mateInTwoMoves(chess: Chess): string[] {
  const forcing: string[] = [];
  for (const move of chess.moves({ verbose: true })) {
    chess.move(move);
    if (allRepliesAllowMateInOne(chess, move)) forcing.push(uciOf(move));
    chess.undo();
  }
  return forcing;
}

function addChessFinding(
  findings: PuzzleQualityFinding[],
  rule: string,
  target: string,
  message: string
): void {
  const match = CHESS_PUZZLE_QUALITY_RULES.find((item) => item.id === rule);
  findings.push({
    rule,
    target,
    message,
    remedy: match?.remedy ?? 'Fix the puzzle quality violation.',
  });
}

type MatePlyContext = {
  readonly id: string;
  readonly ply: number;
  readonly move: string;
  readonly totalMoves: number;
  readonly mateMode: 'm1-and-m2' | 'm1-only';
  readonly role: 'mate' | 'tactic';
};

function checkMateInTwoPly(
  chess: Chess,
  context: MatePlyContext,
  findings: PuzzleQualityFinding[]
): void {
  if (
    context.mateMode !== 'm1-and-m2' ||
    context.role !== 'mate' ||
    context.totalMoves - 1 - context.ply !== 2
  )
    return;
  const m2 = mateInTwoMoves(chess);
  if (m2.length !== 1 || m2[0] !== context.move) {
    addChessFinding(
      findings,
      'CH-UNIQUE-M2',
      context.id,
      `Expected unique M2=${context.move}, got [${m2.join(',')}]`
    );
  }
}

function checkMatePly(
  chess: Chess,
  context: MatePlyContext,
  findings: PuzzleQualityFinding[]
): void {
  const m1 = mateInOneMoves(chess);
  if (context.ply === context.totalMoves - 1 && context.role === 'mate') {
    if (m1.length !== 1 || m1[0] !== context.move) {
      addChessFinding(
        findings,
        'CH-UNIQUE-M1',
        context.id,
        `Expected unique M1=${context.move}, got [${m1.join(',')}]`
      );
    }
    return;
  }
  if (m1.length > 0) {
    addChessFinding(
      findings,
      'CH-NO-MISSED-M1',
      context.id,
      `Missed M1 at ply ${context.ply}: [${m1.join(',')}]`
    );
    return;
  }
  checkMateInTwoPly(chess, context, findings);
}

function checkCalibration(
  puzzle: ChessPuzzleQualitySample,
  pinnedIds: ReadonlySet<string>,
  findings: PuzzleQualityFinding[]
): void {
  if (pinnedIds.has(puzzle.id)) return;
  if (
    puzzle.popularity < 85 ||
    puzzle.ratingDeviation > 100 ||
    puzzle.plays < 100
  ) {
    addChessFinding(
      findings,
      'CH-RATING-CALIBRATED',
      puzzle.id,
      `Uncalibrated metrics pop=${puzzle.popularity}, rd=${puzzle.ratingDeviation}, plays=${puzzle.plays}`
    );
  }
}

type LineEvalMode = {
  readonly mateMode: 'm1-and-m2' | 'm1-only';
  readonly role: 'mate' | 'tactic';
};

function playPuzzleLine(
  chess: Chess,
  puzzle: ChessPuzzleQualitySample,
  evalMode: LineEvalMode,
  findings: PuzzleQualityFinding[]
): string {
  let finalSan = '';
  for (let ply = 1; ply < puzzle.moves.length; ply += 1) {
    const move = puzzle.moves[ply] ?? '';
    if (ply % 2 === 1) {
      checkMatePly(
        chess,
        {
          id: puzzle.id,
          ply,
          move,
          totalMoves: puzzle.moves.length,
          mateMode: evalMode.mateMode,
          role: evalMode.role,
        },
        findings
      );
    }
    const san = playUci(chess, move);
    if (san === null) {
      addChessFinding(
        findings,
        'CH-UNIQUE-M1',
        puzzle.id,
        `Illegal line move ${move} at ply ${ply}`
      );
      return finalSan;
    }
    finalSan = san;
  }
  return finalSan;
}

function evaluatePuzzleLine(
  puzzle: ChessPuzzleQualitySample,
  mateMode: 'm1-and-m2' | 'm1-only',
  findings: PuzzleQualityFinding[]
): string | null {
  const chess = new Chess(puzzle.fen);
  const setup = puzzle.moves[0] ?? '';
  if (playUci(chess, setup) === null) {
    addChessFinding(findings, 'CH-UNIQUE-M1', puzzle.id, 'Illegal setup move');
    return null;
  }
  const postSetupFen = chess.fen().split(' ').slice(0, 4).join(' ');
  const isMate = puzzle.themes.includes('mate');
  const finalSan = playPuzzleLine(
    chess,
    puzzle,
    { mateMode, role: isMate ? 'mate' : 'tactic' },
    findings
  );
  if (finalSan !== '' && isMate !== finalSan.endsWith('#')) {
    addChessFinding(
      findings,
      'CH-MATE-TAG-CONSISTENT',
      puzzle.id,
      isMate
        ? 'Tagged mate without terminal checkmate'
        : 'Terminates in checkmate without mate tag'
    );
  }
  return postSetupFen;
}

export function assessChessPuzzleQuality(
  puzzle: ChessPuzzleQualitySample,
  options: ChessPuzzleQualityOptions = {}
): readonly PuzzleQualityFinding[] {
  const findings: PuzzleQualityFinding[] = [];
  evaluatePuzzleLine(
    puzzle,
    options.checkMateInTwo === true ? 'm1-and-m2' : 'm1-only',
    findings
  );
  if (options.checkCalibration === true) {
    checkCalibration(puzzle, options.pinnedIds ?? new Set(), findings);
  }
  return findings;
}

type CatalogMetrics = {
  readonly ids: Set<string>;
  readonly postSetupFens: Set<string>;
  readonly coveredThemes: Set<string>;
  readonly bandCounts: number[];
  minRating: number;
  maxRating: number;
  mate1Count: number;
};

function ratingBandOf(rating: number): number {
  if (rating < 600) return 0;
  if (rating >= 2600) return 11;
  return Math.floor((rating - 400) / 200);
}

function recordDuplicateChecks(
  puzzle: ChessPuzzleQualitySample,
  postFen: string | null,
  metrics: CatalogMetrics,
  findings: PuzzleQualityFinding[]
): void {
  if (metrics.ids.has(puzzle.id)) {
    addChessFinding(
      findings,
      'CH-STRATIFIED-THEMES',
      puzzle.id,
      'Duplicate puzzle id in catalog'
    );
  }
  metrics.ids.add(puzzle.id);
  if (postFen === null) return;
  if (metrics.postSetupFens.has(postFen)) {
    addChessFinding(
      findings,
      'CH-STRATIFIED-THEMES',
      puzzle.id,
      'Duplicate post-setup position in catalog'
    );
  }
  metrics.postSetupFens.add(postFen);
}

function recordPuzzleMetrics(
  puzzle: ChessPuzzleQualitySample,
  postFen: string | null,
  metrics: CatalogMetrics,
  findings: PuzzleQualityFinding[]
): void {
  recordDuplicateChecks(puzzle, postFen, metrics, findings);
  if (puzzle.rating < metrics.minRating) metrics.minRating = puzzle.rating;
  if (puzzle.rating > metrics.maxRating) metrics.maxRating = puzzle.rating;
  const band = ratingBandOf(puzzle.rating);
  metrics.bandCounts[band] = (metrics.bandCounts[band] ?? 0) + 1;
  for (const theme of puzzle.themes) metrics.coveredThemes.add(theme);
  if (puzzle.themes.includes('mateIn1')) metrics.mate1Count += 1;
}

function checkCatalogRangeAndBands(
  metrics: CatalogMetrics,
  options: ChessCatalogQualityOptions,
  findings: PuzzleQualityFinding[]
): void {
  if (metrics.minRating > 600 || metrics.maxRating < 2400) {
    addChessFinding(
      findings,
      'CH-STRATIFIED-THEMES',
      'catalog',
      `Rating span ${metrics.minRating}..${metrics.maxRating} does not cover <=600..>=2400`
    );
  }
  const minBand = options.minBandCount ?? 0;
  for (let b = 0; b <= 10; b += 1) {
    if ((metrics.bandCounts[b] ?? 0) < minBand) {
      addChessFinding(
        findings,
        'CH-STRATIFIED-THEMES',
        `band-${b}`,
        `Rating band ${b} has ${metrics.bandCounts[b] ?? 0} puzzles (< ${minBand})`
      );
    }
  }
}

function checkCatalogThemesAndRequired(
  total: number,
  metrics: CatalogMetrics,
  options: ChessCatalogQualityOptions,
  findings: PuzzleQualityFinding[]
): void {
  for (const req of options.requiredIds ?? []) {
    if (!metrics.ids.has(req)) {
      addChessFinding(
        findings,
        'CH-STRATIFIED-THEMES',
        req,
        'Required reference puzzle is missing from catalog'
      );
    }
  }
  const maxM1 = options.maxMateInOneShare ?? 1;
  if (total > 0 && metrics.mate1Count / total > maxM1) {
    addChessFinding(
      findings,
      'CH-STRATIFIED-THEMES',
      'catalog',
      `mateIn1 count ${metrics.mate1Count}/${total} exceeds share ${maxM1}`
    );
  }
  if (options.requireAllThemes !== true) return;
  const missing = CHESS_PUZZLE_THEMES.filter(
    (theme) => !metrics.coveredThemes.has(theme)
  );
  if (missing.length > 0) {
    addChessFinding(
      findings,
      'CH-STRATIFIED-THEMES',
      'themes',
      `Missing tactical themes: ${missing.join(', ')}`
    );
  }
}

export function assessChessCatalogQuality(
  puzzles: readonly ChessPuzzleQualitySample[],
  options: ChessCatalogQualityOptions = {}
): readonly PuzzleQualityFinding[] {
  const findings: PuzzleQualityFinding[] = [];
  const metrics: CatalogMetrics = {
    ids: new Set(),
    postSetupFens: new Set(),
    coveredThemes: new Set(),
    bandCounts: new Array<number>(12).fill(0),
    minRating: Number.POSITIVE_INFINITY,
    maxRating: Number.NEGATIVE_INFINITY,
    mate1Count: 0,
  };
  const pinnedIds = options.pinnedIds ?? new Set();
  const mateMode = options.checkMateInTwo === true ? 'm1-and-m2' : 'm1-only';
  for (const puzzle of puzzles) {
    const postFen = evaluatePuzzleLine(puzzle, mateMode, findings);
    if (options.checkCalibration === true)
      checkCalibration(puzzle, pinnedIds, findings);
    recordPuzzleMetrics(puzzle, postFen, metrics, findings);
  }
  checkCatalogRangeAndBands(metrics, options, findings);
  checkCatalogThemesAndRequired(puzzles.length, metrics, options, findings);
  return findings;
}
