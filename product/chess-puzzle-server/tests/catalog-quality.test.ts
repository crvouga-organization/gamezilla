import { expect, setDefaultTimeout, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolveChessPuzzlesLoadFilePath } from '@product/chess-puzzle-server/load-file';
import { PuzzleValidationReport } from '@product/chess-puzzle-server/puzzle-validation-report';
import { CHESS_PUZZLE_THEMES } from '@product/chess-puzzle-shared/chess-puzzle-themes';
import { playUci } from '@platform/chess-rules-shared/moves';
import { Chess, type Move } from 'chess.js';
import { parse } from 'csv-parse/sync';

function parseThemeList(raw: string | undefined): string[] {
  const parsed: unknown = JSON.parse(raw ?? '[]');
  if (!Array.isArray(parsed)) throw new Error('Expected theme array');
  const themes: string[] = [];
  for (const item of parsed) {
    if (typeof item !== 'string') throw new Error('Expected string theme');
    themes.push(item);
  }
  return themes;
}

function toStringRecord(entry: unknown): Record<string, string> {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry))
    throw new Error('Expected CSV record object');
  const row: Record<string, string> = {};
  for (const [key, value] of Object.entries(entry)) {
    if (typeof value !== 'string')
      throw new Error(`Expected string field for ${key}`);
    row[key] = value;
  }
  return row;
}

function parseCsvRows(csv: string): Record<string, string>[] {
  const raw: unknown = parse(csv, { columns: true, skip_empty_lines: true });
  if (!Array.isArray(raw)) throw new Error('Expected CSV rows array');
  return raw.map(toStringRecord);
}

setDefaultTimeout(120_000);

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

type AuditAccumulator = {
  readonly ids: Set<string>;
  readonly postSetupFens: Set<string>;
  readonly coveredThemes: Set<string>;
  readonly bandCounts: number[];
  readonly mateIssues: string[];
  minRating: number;
  maxRating: number;
  mate1Count: number;
};

function checkPlayerPly(
  chess: Chess,
  context: {
    readonly id: string;
    readonly ply: number;
    readonly move: string;
    readonly totalMoves: number;
    readonly isMate: boolean;
  },
  issues: string[]
): void {
  const m1 = mateInOneMoves(chess);
  if (context.ply === context.totalMoves - 1 && context.isMate) {
    if (m1.length !== 1 || m1[0] !== context.move)
      issues.push(
        `${context.id}: expected unique M1=${context.move}, got [${m1.join(',')}]`
      );
    return;
  }
  if (m1.length > 0) {
    issues.push(
      `${context.id}: missed/early M1 at ply ${context.ply}: [${m1.join(',')}]`
    );
    return;
  }
  if (context.isMate && context.totalMoves - 1 - context.ply === 2) {
    const m2 = mateInTwoMoves(chess);
    if (m2.length !== 1 || m2[0] !== context.move)
      issues.push(
        `${context.id}: expected unique M2=${context.move}, got [${m2.join(',')}]`
      );
  }
}

function auditPuzzleLine(
  row: Record<string, string>,
  isMate: boolean,
  acc: AuditAccumulator
): void {
  const id = row['id'] ?? '';
  const moves = (row['moves'] ?? '').trim().split(/\s+/);
  const chess = new Chess(row['fen'] ?? '');
  if (playUci(chess, moves[0] ?? '') === null) {
    acc.mateIssues.push(`${id}: illegal setup move`);
    return;
  }
  acc.postSetupFens.add(chess.fen().split(' ').slice(0, 4).join(' '));

  for (let ply = 1; ply < moves.length; ply += 1) {
    const move = moves[ply] ?? '';
    if (ply % 2 === 1) {
      checkPlayerPly(
        chess,
        { id, ply, move, totalMoves: moves.length, isMate },
        acc.mateIssues
      );
    }
    if (playUci(chess, move) === null) {
      acc.mateIssues.push(`${id}: illegal line move ${move} at ply ${ply}`);
      return;
    }
  }
}

function recordBandAndRating(rating: number, acc: AuditAccumulator): void {
  if (rating < acc.minRating) acc.minRating = rating;
  if (rating > acc.maxRating) acc.maxRating = rating;
  const band =
    rating < 600 ? 0 : rating >= 2600 ? 11 : Math.floor((rating - 400) / 200);
  acc.bandCounts[band] = (acc.bandCounts[band] ?? 0) + 1;
}

function auditCatalogRow(
  row: Record<string, string>,
  report: PuzzleValidationReport,
  acc: AuditAccumulator
): void {
  report.add('load-csv', row);
  acc.ids.add(row['id'] ?? '');
  recordBandAndRating(Number(row['rating']), acc);

  const themes = parseThemeList(row['themes']);
  for (const theme of themes) acc.coveredThemes.add(theme);
  if (themes.includes('mateIn1')) acc.mate1Count += 1;

  auditPuzzleLine(row, themes.includes('mate'), acc);
}

test('the 2,000-row chess load catalog is strictly dual-free, stratified, and covers all 73 themes', () => {
  const csv = readFileSync(resolveChessPuzzlesLoadFilePath(), 'utf8');
  const records = parseCsvRows(csv);
  expect(records).toHaveLength(2000);

  const report = new PuzzleValidationReport();
  const acc: AuditAccumulator = {
    ids: new Set(),
    postSetupFens: new Set(),
    coveredThemes: new Set(),
    bandCounts: new Array<number>(12).fill(0),
    mateIssues: [],
    minRating: Number.POSITIVE_INFINITY,
    maxRating: Number.NEGATIVE_INFINITY,
    mate1Count: 0,
  };
  for (const row of records) auditCatalogRow(row, report, acc);

  expect(report.summary()).toMatchObject({
    checked: 2000,
    valid: 2000,
    invalid: 0,
    samples: [],
  });
  expect(acc.ids.size).toBe(2000);
  expect(acc.postSetupFens.size).toBe(2000);
  for (const required of ['007hv', '01zsb', '01Xbe', '002X3']) {
    expect(acc.ids.has(required)).toBe(true);
  }
  expect(acc.mateIssues).toEqual([]);
  expect(acc.minRating).toBeLessThanOrEqual(600);
  expect(acc.maxRating).toBeGreaterThanOrEqual(2400);
  for (let b = 0; b <= 10; b += 1) {
    expect(acc.bandCounts[b]).toBeGreaterThanOrEqual(50);
  }
  expect(acc.mate1Count).toBeLessThanOrEqual(400);
  expect(
    CHESS_PUZZLE_THEMES.filter((theme) => !acc.coveredThemes.has(theme))
  ).toEqual([]);
}, 120_000);
