import { describe, expect, test } from 'bun:test';
import type { ScenarioFailure } from '@pkgs/deterministic-scenario-shared-ts/failure';
import type { ScenarioTarget } from '@pkgs/deterministic-scenario-shared-ts/target';
import type {
  ClassificationInput,
  FindingKind,
} from '@pkgs/exploratory-testing-shared-ts/classify';
import { classify } from '@pkgs/exploratory-testing-shared-ts/classify';
import { tallyTarget } from './shared-tally-target';

const PRODUCT = 'pkgs/chess-rules-shared-ts/src/moves.ts:4 legalMoves';
const TEST_CODE = 'pkgs/room-root-harness-ts/src/clients.ts:9 attach';
const SIMULATED = tallyTarget(null);
const DIRECT: ScenarioTarget = {
  ...SIMULATED,
  simulated: false,
  invariants: SIMULATED.invariants.map((spec) => ({
    ...spec,
    trust: 'proven',
  })),
};

function failure(changes: Partial<ScenarioFailure>): ScenarioFailure {
  return {
    phase: 'steps',
    step: 0,
    action: 'add',
    virtualMs: 0,
    kind: 'invariant',
    invariant: 'tally.adds-up',
    errorName: 'Error',
    message: 'the total does not add up',
    frames: [PRODUCT],
    fingerprint: 'f',
    ...changes,
  };
}

const CONFIRMED = {
  attempts: 3,
  reproduced: 3,
  identical: true,
  divergence: null,
};

function verdict(changes: Partial<ClassificationInput>): FindingKind {
  return classify({
    target: SIMULATED,
    failure: failure({}),
    confirmation: CONFIRMED,
    otherFidelity: null,
    ...changes,
  }).finding;
}

describe('a finding is a product bug only with evidence', () => {
  test.each<[string, Partial<ClassificationInput>, FindingKind]>([
    ['a broken invariant inside a simulation', {}, 'unconfirmed'],
    [
      'a broken proven invariant without a simulator',
      { target: DIRECT },
      'product-bug',
    ],
    [
      'a product crash without a simulator',
      { target: DIRECT, failure: failure({ kind: 'crash', invariant: null }) },
      'product-bug',
    ],
    [
      'a crash in test code',
      {
        target: DIRECT,
        failure: failure({
          kind: 'crash',
          invariant: null,
          frames: [TEST_CODE, PRODUCT],
        }),
      },
      'unconfirmed',
    ],
    [
      'a failure seen at a higher fidelity too',
      { otherFidelity: 'reproduced' },
      'product-bug',
    ],
    [
      'a failure that differs at a higher fidelity',
      { otherFidelity: 'different' },
      'unconfirmed',
    ],
    [
      'a failure that never came back',
      { confirmation: { ...CONFIRMED, reproduced: 0 } },
      'unreproducible',
    ],
    [
      'a failure that came back only sometimes',
      { confirmation: { ...CONFIRMED, reproduced: 1 } },
      'infrastructure-bug',
    ],
    [
      'one scenario that ran in two ways',
      { failure: failure({ kind: 'nondeterminism' }) },
      'infrastructure-bug',
    ],
    [
      'a generator that failed',
      { failure: failure({ kind: 'generator', invariant: null }) },
      'generator-bug',
    ],
  ])('%s', (_name, changes, expected) => {
    expect(verdict(changes)).toBe(expected);
  });
});

test('severity comes from the invariant, and every verdict says why', () => {
  const { severity, reasons, reproduction } = classify({
    target: SIMULATED,
    failure: failure({ invariant: 'tally.never-goes-back' }),
    confirmation: CONFIRMED,
    otherFidelity: 'different',
  });
  expect([severity, reproduction]).toEqual(['medium', 'confirmed']);
  expect(reasons).toHaveLength(2);
});
