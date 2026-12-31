import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';

export type MoveEvaluation = {
  readonly side: string;
  readonly matched: boolean;
  readonly best: number;
  readonly second: number | null;
  readonly played: number;
  readonly book: boolean;
};

export type Curve = {
  readonly base: number;
  readonly gap: number;
  readonly gapSquared: number;
  readonly rating: number;
  readonly gapByRating: number;
};

export type AgreementModel = {
  readonly match: Curve;
  readonly loss: Curve;
  readonly lossVariance: number;
  readonly agreementSpread: number;
  readonly accuracySpread: number;
  readonly correlation: number;
  readonly ratings: { readonly lowest: number; readonly highest: number };
};

export type EngineAgreement = {
  readonly decisions: number;
  readonly matched: number;
  readonly expectedMatched: number;
  readonly lost: number;
  readonly expectedLost: number;
  readonly agreement: number;
  readonly accuracy: number;
  readonly standsOut: number;
};

const FEWEST_DECISIONS = 15;
const OPEN_FROM = 0.1;
const OPEN_TO = 0.9;
const MOST_LOST = 0.3;

const FEWEST_GAMES = 5;
const LATEST_GAMES = 20;
const LOOK_FROM = 4;

export type Decision = {
  readonly matched: boolean;
  readonly lost: number;
  readonly gap: number;
};

export function decisionOf(move: MoveEvaluation): Decision | null {
  if (move.book || move.second === null) return null;
  if (move.best < OPEN_FROM || move.best > OPEN_TO) return null;
  return {
    matched: move.matched,
    lost: move.matched
      ? 0
      : Math.min(MOST_LOST, Math.max(0, move.best - move.played)),
    gap: Math.max(0, move.best - move.second),
  };
}

const TERMS = [
  'base',
  'gap',
  'gapSquared',
  'rating',
  'gapByRating',
] as const satisfies readonly (keyof Curve)[];

export function curveTerms(gap: number, rating: number): readonly number[] {
  const width = Math.log((gap + 0.01) / 0.05);
  const strength = (rating - 1_800) / 1_000;
  return [1, width, width * width, strength, width * strength];
}

export function curveOf(coefficients: readonly number[]): Curve {
  const [base, gap, gapSquared, rating, gapByRating] = coefficients;
  return {
    base: present(base, 'the base of a curve'),
    gap: present(gap, 'the gap coefficient'),
    gapSquared: present(gapSquared, 'the squared gap coefficient'),
    rating: present(rating, 'the rating coefficient'),
    gapByRating: present(gapByRating, 'the gap by rating coefficient'),
  };
}

function valueOn(curve: Curve, gap: number, rating: number): number {
  return sum(
    curveTerms(gap, rating).map(
      (term, index) =>
        term * curve[present(TERMS[index], 'a term of the curve')]
    )
  );
}

export function matchChance(curve: Curve, gap: number, rating: number): number {
  return 1 / (1 + Math.exp(-valueOn(curve, gap, rating)));
}

export function expectedLoss(
  curve: Curve,
  gap: number,
  rating: number
): number {
  return Math.exp(valueOn(curve, gap, rating));
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function deviations(excess: number, variance: number, spread: number): number {
  const deviation = Math.sqrt(variance) * spread;
  assert.positive(deviation, 'honest play varies from match to match');
  return excess / deviation;
}

export function engineAgreement(
  moves: readonly MoveEvaluation[],
  player: { readonly side: string; readonly rating: number },
  model: AgreementModel
): EngineAgreement | null {
  assert.number(player.rating, 'agreement is relative to a known rating');
  const decisions = moves
    .filter((move) => move.side === player.side)
    .map(decisionOf)
    .filter((decision) => decision !== null);
  if (decisions.length < FEWEST_DECISIONS) return null;
  const { lowest, highest } = model.ratings;
  const rating = Math.min(highest, Math.max(lowest, player.rating));
  const chances = decisions.map(({ gap }) =>
    matchChance(model.match, gap, rating)
  );
  const matched = decisions.filter((decision) => decision.matched).length;
  const expectedMatched = sum(chances);
  const lost = sum(decisions.map((decision) => decision.lost));
  const expectedLost = sum(
    decisions.map(({ gap }) => expectedLoss(model.loss, gap, rating))
  );
  const agreement = deviations(
    matched - expectedMatched,
    sum(chances.map((chance) => chance * (1 - chance))),
    model.agreementSpread
  );
  const accuracy = deviations(
    expectedLost - lost,
    model.lossVariance * expectedLost,
    model.accuracySpread
  );
  return {
    decisions: decisions.length,
    matched,
    expectedMatched,
    lost,
    expectedLost,
    agreement,
    accuracy,
    standsOut: deviations(agreement + accuracy, 2 * (1 + model.correlation), 1),
  };
}

export function agreementAcross(
  latestFirst: readonly EngineAgreement[]
): number | null {
  if (latestFirst.length < FEWEST_GAMES) return null;
  const latest = latestFirst.slice(0, LATEST_GAMES);
  return deviations(
    sum(latest.map((game) => game.standsOut)),
    latest.length,
    1
  );
}

export function agreementWorthALook(
  latestFirst: readonly EngineAgreement[]
): boolean {
  const together = agreementAcross(latestFirst);
  return together !== null && together >= LOOK_FROM;
}
