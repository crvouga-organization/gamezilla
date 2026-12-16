import { expect, setDefaultTimeout, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolveChessPuzzlesLoadFilePath } from '@libs/chess-puzzle-server-ts/load-file';
import { PuzzleValidationReport } from '@libs/chess-puzzle-server-ts/puzzle-validation-report';
import {
  assessChessCatalogQuality,
  type ChessPuzzleQualitySample,
} from '@libs/chess-puzzle-shared-ts/puzzle-quality';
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

function toQualitySample(
  row: Readonly<Record<string, string>>
): ChessPuzzleQualitySample {
  return {
    id: row['id'] ?? '',
    fen: row['fen'] ?? '',
    moves: (row['moves'] ?? '').trim().split(/\s+/u),
    rating: Number(row['rating']),
    ratingDeviation: Number(row['rating_deviation']),
    popularity: Number(row['popularity']),
    plays: Number(row['nb_plays']),
    themes: parseThemeList(row['themes']),
  };
}

setDefaultTimeout(120_000);

const PINNED_REFERENCE_IDS = ['007hv', '01zsb', '01Xbe', '002X3'] as const;

test('the 2,000-row chess load catalog is strictly dual-free, calibrated, stratified, and covers all 73 themes', () => {
  const csv = readFileSync(resolveChessPuzzlesLoadFilePath(), 'utf8');
  const records = parseCsvRows(csv);
  expect(records).toHaveLength(2000);

  const report = new PuzzleValidationReport();
  for (const row of records) report.add('load-csv', row);
  expect(report.summary()).toMatchObject({
    checked: 2000,
    valid: 2000,
    invalid: 0,
    samples: [],
  });

  const findings = assessChessCatalogQuality(records.map(toQualitySample), {
    checkMateInTwo: true,
    checkCalibration: true,
    pinnedIds: new Set(PINNED_REFERENCE_IDS),
    requiredIds: PINNED_REFERENCE_IDS,
    minBandCount: 50,
    maxMateInOneShare: 0.2,
    requireAllThemes: true,
  });
  expect(findings).toEqual([]);
}, 120_000);
