import { expect, test } from 'bun:test';
import { CHESS_PUZZLE_THEMES } from '@libs/chess-puzzle-shared-ts/chess-puzzle-themes';
import {
  assessChessCatalogQuality,
  assessChessPuzzleQuality,
  CHESS_PUZZLE_QUALITY_RULES,
  type ChessPuzzleQualitySample,
} from '@libs/chess-puzzle-shared-ts/puzzle-quality';

const VALID_MATE_IN_ONE: ChessPuzzleQualitySample = {
  id: 'valid-m1',
  fen: '6k1/5p1p/1p4p1/p1bN1p2/2Pq1P2/1P5P/1P1Q2P1/7K w - - 1 32',
  moves: ['d2c3', 'd4g1'],
  rating: 1275,
  ratingDeviation: 75,
  popularity: 95,
  plays: 400,
  themes: ['endgame', 'mate', 'mateIn1', 'oneMove'],
};

const DUAL_MATE_IN_ONE: ChessPuzzleQualitySample = {
  id: 'dual-m1',
  fen: '7k/RR6/8/p7/8/8/8/6K1 b - - 0 1',
  moves: ['a5a4', 'b7b8'],
  rating: 1200,
  ratingDeviation: 80,
  popularity: 95,
  plays: 400,
  themes: ['mate', 'mateIn1', 'oneMove'],
};

const MISSED_MATE_IN_ONE: ChessPuzzleQualitySample = {
  id: 'missed-m1',
  fen: '7k/RR6/8/p7/8/8/8/6K1 b - - 0 1',
  moves: ['a5a4', 'b7c7', 'a4a3', 'c7c8'],
  rating: 1200,
  ratingDeviation: 80,
  popularity: 95,
  plays: 400,
  themes: ['mate', 'mateIn2', 'short'],
};

test('CHESS_PUZZLE_QUALITY_RULES declare unique ids and clean metadata', () => {
  const ids = CHESS_PUZZLE_QUALITY_RULES.map((rule) => rule.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(CHESS_PUZZLE_THEMES).toHaveLength(73);
});

test('assessChessPuzzleQuality catches dual M1, missed M1, tag mismatch, and poor calibration', () => {
  expect(
    assessChessPuzzleQuality(VALID_MATE_IN_ONE, {
      checkMateInTwo: true,
      checkCalibration: true,
    })
  ).toEqual([]);

  expect(
    assessChessPuzzleQuality(DUAL_MATE_IN_ONE).some(
      (item) => item.rule === 'CH-UNIQUE-M1'
    )
  ).toBe(true);

  expect(
    assessChessPuzzleQuality(MISSED_MATE_IN_ONE).some(
      (item) => item.rule === 'CH-NO-MISSED-M1'
    )
  ).toBe(true);

  const untaggedMate: ChessPuzzleQualitySample = {
    ...VALID_MATE_IN_ONE,
    id: 'untagged',
    themes: ['endgame', 'crushing'],
  };
  expect(
    assessChessPuzzleQuality(untaggedMate).some(
      (item) => item.rule === 'CH-MATE-TAG-CONSISTENT'
    )
  ).toBe(true);

  const lowCalib: ChessPuzzleQualitySample = {
    ...VALID_MATE_IN_ONE,
    id: 'low-calib',
    ratingDeviation: 140,
    plays: 25,
  };
  expect(
    assessChessPuzzleQuality(lowCalib, { checkCalibration: true }).some(
      (item) => item.rule === 'CH-RATING-CALIBRATED'
    )
  ).toBe(true);
  expect(
    assessChessPuzzleQuality(lowCalib, {
      checkCalibration: true,
      pinnedIds: new Set(['low-calib']),
    })
  ).toEqual([]);
});

test('assessChessCatalogQuality catches duplicate positions and theme gaps', () => {
  const duplicateFen = { ...VALID_MATE_IN_ONE, id: 'copy-id' };
  const rules = new Set(
    assessChessCatalogQuality([VALID_MATE_IN_ONE, duplicateFen], {
      minBandCount: 1,
      requireAllThemes: true,
      requiredIds: ['missing-req'],
    }).map((item) => item.rule)
  );
  expect(rules.has('CH-STRATIFIED-THEMES')).toBe(true);
});
