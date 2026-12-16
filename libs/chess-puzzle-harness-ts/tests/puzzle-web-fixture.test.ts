import { describe, expect, test } from 'bun:test';
import { HARNESS_CHESS_PUZZLES_WEB_CSV } from '@libs/chess-puzzle-harness-ts/chess-puzzles-web-fixture';
import { parseHarnessChessPuzzleCsv } from '@libs/chess-puzzle-harness-ts/seed-harness-chess-puzzles-web';
import { PuzzleValidationReport } from '@libs/chess-puzzle-server-ts/puzzle-validation-report';
import {
  assessChessCatalogQuality,
  type ChessPuzzleQualitySample,
} from '@libs/chess-puzzle-shared-ts/puzzle-quality';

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

function toQualitySample(
  record: Readonly<Record<string, string>>
): ChessPuzzleQualitySample {
  return {
    id: record['id'] ?? '',
    fen: record['fen'] ?? '',
    moves: (record['moves'] ?? '').trim().split(/\s+/u),
    rating: Number(record['rating']),
    ratingDeviation: Number(record['rating_deviation']),
    popularity: Number(record['popularity']),
    plays: Number(record['nb_plays']),
    themes: parseThemeList(record['themes']),
  };
}

const PINNED_REFERENCE_IDS = ['007hv', '01zsb', '01Xbe', '002X3'] as const;

describe('harness web puzzle fixture', () => {
  test('every row passes the §23 validation pass', () => {
    const report = new PuzzleValidationReport();
    const records = parseHarnessChessPuzzleCsv(HARNESS_CHESS_PUZZLES_WEB_CSV);
    for (const record of records) report.add('web-fixture', record);
    const summary = report.summary();
    expect(summary.samples).toEqual([]);
    expect(summary).toMatchObject({ checked: 50, valid: 50, invalid: 0 });
  });

  test('every web fixture row is dual-mate-free, calibrated, and spans low to high ratings', () => {
    const records = parseHarnessChessPuzzleCsv(HARNESS_CHESS_PUZZLES_WEB_CSV);
    const findings = assessChessCatalogQuality(records.map(toQualitySample), {
      checkMateInTwo: true,
      checkCalibration: true,
      pinnedIds: new Set(PINNED_REFERENCE_IDS),
      requiredIds: PINNED_REFERENCE_IDS,
      maxMateInOneShare: 0.25,
    });
    expect(findings).toEqual([]);
  });
});
