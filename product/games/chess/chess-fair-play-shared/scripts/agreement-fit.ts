import { present } from '@platform/assert-shared/present';
import {
  type AgreementModel,
  type Curve,
  curveOf,
  curveTerms,
  type Decision,
  decisionOf,
  engineAgreement,
  expectedLoss,
  matchChance,
} from '@product/game-analysis-shared/engine-agreement';
import { readMoves, type WrittenPlay } from './agreement-sample';

type Observation = Decision & { readonly rating: number };

const STEPS = 30;
const RATINGS = { lowest: 1_000, highest: 2_800 } as const;

function mean(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function spread(values: readonly number[]): number {
  const middle = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - middle) ** 2)));
}

function solve(rows: number[][], right: readonly number[]): number[] {
  const system = rows.map((row, index) => [...row, right[index] ?? 0]);
  const at = (row: number, column: number) =>
    present(system[row]?.[column], 'a cell of the system');
  for (let step = 0; step < system.length; step++) {
    const pivot = system
      .map((_, index) => index)
      .slice(step)
      .reduce((best, index) =>
        Math.abs(at(index, step)) > Math.abs(at(best, step)) ? index : best
      );
    const chosen = present(system[pivot], 'the pivot row');
    system[pivot] = present(system[step], 'the row it replaces');
    system[step] = chosen;
    for (let row = 0; row < system.length; row++) {
      if (row === step) continue;
      const factor = at(row, step) / at(step, step);
      system[row] = present(system[row], 'a row of the system').map(
        (cell, column) => cell - factor * at(step, column)
      );
    }
  }
  return system.map((_, index) => at(index, system.length) / at(index, index));
}

type Family = {
  readonly start: number;
  readonly value: (observation: Observation) => number;
  readonly expected: (curve: Curve, gap: number, rating: number) => number;
  readonly variance: (expected: number) => number;
};

function pull(
  observation: Observation,
  curve: Curve,
  family: Family
): { readonly slope: number[]; readonly bend: number[][] } {
  const { gap, rating } = observation;
  const terms = curveTerms(gap, rating);
  const expected = family.expected(curve, gap, rating);
  const missed = family.value(observation) - expected;
  const weight = family.variance(expected);
  return {
    slope: terms.map((term) => term * missed),
    bend: terms.map((term) => terms.map((other) => term * other * weight)),
  };
}

function addTo(total: number[], more: readonly number[]): void {
  for (const [index, value] of more.entries())
    total[index] = (total[index] ?? 0) + value;
}

function fitCurve(all: readonly Observation[], family: Family): Curve {
  let coefficients = [family.start, 0, 0, 0, 0];
  for (let step = 0; step < STEPS; step++) {
    const curve = curveOf(coefficients);
    const slope: number[] = [];
    const bend: number[][] = coefficients.map(() => []);
    for (const observation of all) {
      const pulled = pull(observation, curve, family);
      addTo(slope, pulled.slope);
      for (const [row, total] of bend.entries())
        addTo(total, present(pulled.bend[row], 'a row of the bend'));
    }
    const change = solve(bend, slope);
    coefficients = coefficients.map(
      (coefficient, index) => coefficient + (change[index] ?? 0)
    );
  }
  return curveOf(coefficients.map((value) => Number(value.toFixed(4))));
}

export function fitAgreementModel(
  plays: readonly WrittenPlay[]
): AgreementModel {
  const all = plays.flatMap(({ moves, rating }) =>
    readMoves(moves)
      .map(decisionOf)
      .filter((decision) => decision !== null)
      .map((decision) => ({ ...decision, rating }))
  );
  const match = fitCurve(all, {
    start: 0,
    value: ({ matched }) => (matched ? 1 : 0),
    expected: matchChance,
    variance: (chance) => chance * (1 - chance),
  });
  const loss = fitCurve(all, {
    start: Math.log(mean(all.map(({ lost }) => lost))),
    value: ({ lost }) => lost,
    expected: expectedLoss,
    variance: (lost) => lost,
  });
  const lossVariance = mean(
    all.map(({ gap, lost, rating }) => {
      const expected = expectedLoss(loss, gap, rating);
      return (lost - expected) ** 2 / expected;
    })
  );
  const plain: AgreementModel = {
    match,
    loss,
    lossVariance,
    agreementSpread: 1,
    accuracySpread: 1,
    correlation: 0,
    ratings: RATINGS,
  };
  const scored = plays
    .map(({ moves, rating }) =>
      engineAgreement(readMoves(moves), { side: 'white', rating }, plain)
    )
    .filter((score) => score !== null);
  const agreement = scored.map((score) => score.agreement);
  const accuracy = scored.map((score) => score.accuracy);
  const agreementSpread = spread(agreement);
  const accuracySpread = spread(accuracy);
  const together = mean(
    scored.map(
      (score) =>
        (score.agreement - mean(agreement)) * (score.accuracy - mean(accuracy))
    )
  );
  const rounded = (value: number) => Number(value.toFixed(4));
  return {
    ...plain,
    lossVariance: rounded(lossVariance),
    agreementSpread: rounded(agreementSpread),
    accuracySpread: rounded(accuracySpread),
    correlation: rounded(together / agreementSpread / accuracySpread),
  };
}
