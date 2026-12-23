import { describe, expect, test } from 'bun:test';
import { HARNESS_CHESS_PUZZLES_WEB_CSV } from '@product/chess-puzzle-harness/chess-puzzles-web-fixture';

import { parseHarnessChessPuzzleCsv } from '@product/chess-puzzle-harness/seed-harness-chess-puzzles-web';
import { PuzzleValidationReport } from '@product/chess-puzzle-server/puzzle-validation-report';
import { playUci } from '@platform/chess-rules-shared/moves';
import { Chess, type Move } from 'chess.js';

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

function checkWebFixtureMatePly(
  chess: Chess,
  context: {
    readonly id: string;
    readonly ply: number;
    readonly move: string;
    readonly isFinal: boolean;
    readonly isMate: boolean;
  },
  issues: string[]
): void {
  const m1 = mateInOneMoves(chess);
  if (context.isFinal && context.isMate) {
    if (m1.length !== 1 || m1[0] !== context.move)
      issues.push(`${context.id}: dual/mismatch M1 [${m1.join(',')}]`);
    return;
  }
  if (m1.length > 0) issues.push(`${context.id}: missed M1 [${m1.join(',')}]`);
}

function validateWebFixtureRow(
  record: Readonly<Record<string, string>>,
  issues: string[]
): number {
  const id = record['id'] ?? '';
  const themes = parseThemeList(record['themes']);
  const isMate = themes.includes('mate');
  const moves = (record['moves'] ?? '').trim().split(/\s+/);
  const chess = new Chess(record['fen'] ?? '');
  playUci(chess, moves[0] ?? '');
  for (let ply = 1; ply < moves.length; ply += 1) {
    const move = moves[ply] ?? '';
    if (ply % 2 === 1) {
      checkWebFixtureMatePly(
        chess,
        { id, ply, move, isFinal: ply === moves.length - 1, isMate },
        issues
      );
    }
    playUci(chess, move);
  }
  return Number(record['rating']);
}

describe('harness web puzzle fixture', () => {
  test('every row passes the §23 validation pass', () => {
    const report = new PuzzleValidationReport();
    const records = parseHarnessChessPuzzleCsv(HARNESS_CHESS_PUZZLES_WEB_CSV);
    for (const record of records) report.add('web-fixture', record);
    const summary = report.summary();
    expect(summary.samples).toEqual([]);
    expect(summary).toMatchObject({ checked: 50, valid: 50, invalid: 0 });
  });

  test('every web fixture row is dual-mate-free and spans low to high ratings', () => {
    const records = parseHarnessChessPuzzleCsv(HARNESS_CHESS_PUZZLES_WEB_CSV);
    const ids = new Set<string>();
    const issues: string[] = [];
    const ratings: number[] = [];

    for (const record of records) {
      ids.add(record['id'] ?? '');
      ratings.push(validateWebFixtureRow(record, issues));
    }

    expect(issues).toEqual([]);
    for (const req of ['007hv', '01zsb', '01Xbe', '002X3'])
      expect(ids.has(req)).toBe(true);
    expect(Math.min(...ratings)).toBeLessThanOrEqual(600);
    expect(Math.max(...ratings)).toBeGreaterThanOrEqual(2400);
  });
});
