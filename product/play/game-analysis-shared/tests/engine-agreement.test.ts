import { describe, expect, test } from 'bun:test';
import {
  type AgreementModel,
  agreementAcross,
  agreementWorthALook,
  type EngineAgreement,
  engineAgreement,
  type MoveEvaluation,
} from '@product/game-analysis-shared/engine-agreement';

const FLAT = { gap: 0, gapSquared: 0, rating: 0, gapByRating: 0 };

const MODEL: AgreementModel = {
  match: { ...FLAT, base: 0 },
  loss: { ...FLAT, base: Math.log(0.03) },
  lossVariance: 0.09,
  agreementSpread: 1,
  accuracySpread: 1,
  correlation: 0,
  ratings: { lowest: 1_000, highest: 2_800 },
};

const MATCH: MoveEvaluation = {
  side: 'white',
  matched: true,
  best: 0.6,
  second: 0.55,
  played: 0.6,
  book: false,
};
const MISS: MoveEvaluation = { ...MATCH, matched: false, played: 0.54 };

function times<Item>(count: number, item: Item): Item[] {
  return Array.from({ length: count }, () => item);
}

const scoreOf = (moves: readonly MoveEvaluation[], rating = 1_800) =>
  engineAgreement(moves, { side: 'white', rating }, MODEL);

const typical = [...times(10, MATCH), ...times(10, MISS)];

const standing = (standsOut: number): EngineAgreement => ({
  decisions: 20,
  matched: 10,
  expectedMatched: 10,
  lost: 0.6,
  expectedLost: 0.6,
  agreement: standsOut,
  accuracy: standsOut,
  standsOut,
});

describe('one match', () => {
  test('playing exactly as the model expects does not stand out', () => {
    const score = scoreOf(typical);
    expect(score).toMatchObject({
      decisions: 20,
      matched: 10,
      expectedMatched: 10,
      agreement: 0,
    });
    expect(score?.lost).toBeCloseTo(0.6);
    expect(score?.expectedLost).toBeCloseTo(0.6);
    expect(score?.standsOut).toBeCloseTo(0);
  });

  test('every move the engine would play stands out by the size of a coin that never lands on tails', () => {
    const score = scoreOf(times(25, MATCH));
    expect(score?.agreement).toBeCloseTo((25 - 12.5) / Math.sqrt(25 / 4));
    expect(score?.accuracy).toBeCloseTo(0.75 / Math.sqrt(0.09 * 0.75));
  });

  test('playing worse than expected never stands out', () => {
    const score = scoreOf(times(20, { ...MISS, played: 0.1 }));
    expect(score?.agreement).toBeLessThan(0);
    expect(score?.accuracy).toBeLessThan(0);
    expect(score?.standsOut).toBeLessThan(0);
  });

  test('one terrible move costs no more than the cap', () => {
    const score = scoreOf([...times(19, MATCH), { ...MISS, played: 0 }]);
    expect(score?.lost).toBeCloseTo(0.3);
  });

  test('a move the engine underrated costs nothing', () => {
    const score = scoreOf([...times(19, MATCH), { ...MISS, played: 0.7 }]);
    expect(score?.lost).toBe(0);
  });
});

describe('which moves count, and for whom', () => {
  test.each([
    ['learned theory', { ...MATCH, book: true }],
    ['the only legal move', { ...MATCH, second: null }],
    ['a won position', { ...MATCH, best: 0.95 }],
    ['a lost position', { ...MATCH, best: 0.05 }],
    ["the opponent's move", { ...MATCH, side: 'black' }],
  ])('%s says nothing about the person', (_, move) => {
    expect(scoreOf([...typical, ...times(30, move)])).toEqual(scoreOf(typical));
  });

  test('fewer than fifteen real choices are not scored', () => {
    expect(scoreOf(times(14, MATCH))).toBeNull();
    expect(scoreOf(times(15, MATCH))).not.toBeNull();
  });

  test('the same moves stand out less for a stronger person', () => {
    const byRating: AgreementModel = {
      ...MODEL,
      match: { ...MODEL.match, rating: 0.5 },
      loss: { ...MODEL.loss, rating: -0.3 },
    };
    const at = (rating: number) =>
      engineAgreement(times(20, MATCH), { side: 'white', rating }, byRating)
        ?.standsOut ?? Number.NaN;
    expect(at(2_400)).toBeLessThan(at(1_800));
    expect(at(1_800)).toBeLessThan(at(1_200));
    expect(at(2_800)).toBe(at(3_400));
    expect(at(1_000)).toBe(at(400));
  });

  test('two numbers that say the same thing count less together', () => {
    const alike: AgreementModel = { ...MODEL, correlation: 1 };
    const moves = times(20, MATCH);
    const apart = scoreOf(moves)?.standsOut ?? Number.NaN;
    const together = engineAgreement(
      moves,
      { side: 'white', rating: 1_800 },
      alike
    )?.standsOut;
    expect(together).toBeCloseTo(apart / Math.SQRT2);
  });

  test('a rating nobody knows is refused', () => {
    expect(() => scoreOf(typical, Number.NaN)).toThrow('known rating');
  });
});

describe('several matches', () => {
  test('four matches are not enough, however they were played', () => {
    const four = times(4, standing(9));
    expect(agreementAcross(four)).toBeNull();
    expect(agreementWorthALook(four)).toBe(false);
  });

  test('a small excess in every match adds up', () => {
    const games = (count: number) => times(count, standing(1));
    expect(agreementAcross(games(9))).toBeCloseTo(3);
    expect(agreementWorthALook(games(9))).toBe(false);
    expect(agreementWorthALook(games(16))).toBe(true);
  });

  test('only the latest twenty matches count', () => {
    const honest = times(20, standing(0));
    const earlier = times(50, standing(5));
    expect(agreementAcross([...honest, ...earlier])).toBe(0);
  });

  test('ordinary matches make up for one that stands out', () => {
    const games = [standing(6), ...times(4, standing(0))];
    expect(agreementWorthALook(games)).toBe(false);
  });
});
