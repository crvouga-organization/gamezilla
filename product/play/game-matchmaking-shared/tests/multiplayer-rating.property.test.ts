import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import {
  type MultiplayerRating,
  rateMultiplayerRound,
} from '@product/game-matchmaking-shared/multiplayer-rating';
import fc from 'fast-check';

const player = fc.record({
  rating: fc.integer({ min: 400, max: 3200 }),
  ratingDeviation: fc.integer({ min: 45, max: 350 }),
  volatilityMicros: fc.integer({ min: 1000, max: 200_000 }),
  games: fc.integer({ min: 0, max: 100_000 }),
});
const result = fc.record({
  opponent: player,
  score: fc.constantFrom(0 as const, 0.5 as const, 1 as const),
});

function estimateRound(
  prior: MultiplayerRating,
  results: Parameters<typeof rateMultiplayerRound>[1]
) {
  const scale = 173.7178;
  const variance = (prior.ratingDeviation / scale) ** 2;
  const previous = (prior.volatilityMicros / 1_000_000) ** 2;
  let gradient = 0;
  let information = 0;
  for (const { opponent, score } of results) {
    const attenuation =
      1 /
      Math.hypot(
        1,
        (Math.sqrt(3) * opponent.ratingDeviation) / (Math.PI * scale)
      );
    const odds = Math.exp(
      (attenuation * (prior.rating - opponent.rating)) / scale
    );
    gradient += attenuation * (score - odds / (1 + odds));
    information += (attenuation ** 2 * odds) / (1 + odds) ** 2;
  }
  let innovation = previous;
  for (let iteration = 0; iteration < 20; iteration++) {
    const penalty = 1 + information * (variance + innovation);
    const adjustment = (gradient / penalty) ** 2 - information / penalty;
    innovation = previous * Math.exp(0.125 * innovation * adjustment);
  }
  const posterior =
    (variance + innovation) / (1 + information * (variance + innovation));
  return {
    rating: Math.min(
      3200,
      Math.max(400, prior.rating + scale * gradient * posterior)
    ),
    ratingDeviation: Math.min(350, Math.max(45, scale * Math.sqrt(posterior))),
    volatilityMicros: Math.max(1000, Math.sqrt(innovation) * 1_000_000),
    games: prior.games + 1,
  };
}

test('rating rounds agree with an independent fixed point solver across seat permutations', () => {
  assertProperty(
    'one rating period for one to three simultaneous opponents',
    fc.property(
      player,
      fc.array(result, { minLength: 1, maxLength: 3 }),
      (prior, opponents) => {
        const expected = estimateRound(prior, opponents);
        const actual = rateMultiplayerRound(prior, opponents);
        expect(actual.games).toBe(expected.games);
        for (const key of [
          'rating',
          'ratingDeviation',
          'volatilityMicros',
        ] as const) {
          const solverTolerance = key === 'volatilityMicros' ? 0.11 : 0.0002;
          expect(Number.isInteger(actual[key])).toBe(true);
          expect(Math.abs(actual[key] - expected[key])).toBeLessThanOrEqual(
            0.5 + solverTolerance
          );
        }
        expect(rateMultiplayerRound(prior, [...opponents].reverse())).toEqual(
          actual
        );
      }
    ),
    { numRuns: 300 }
  );
});
