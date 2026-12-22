import { expect, test } from 'bun:test';
import { promotedCase } from '../src/promoted-case';
import { verdictOn } from '../src/regression-corpus';
import {
  FINGERPRINT,
  FOUND_AT,
  failing,
  played,
  RECORDING,
  skipping,
} from './replays';

const FINDING = {
  replay: RECORDING,
  invariant: 'purse.keeps-coins',
  issue: 9,
  foundAt: FOUND_AT,
};
const NAME = { id: 'purse-loses-coins', summary: 'The purse lost a coin.' };

test('a counterexample that passes now must keep running every step it runs now', () => {
  const regression = promotedCase(FINDING, NAME, played());
  expect(regression).toMatchObject({
    id: 'purse-loses-coins',
    issue: 9,
    failedAt: FOUND_AT,
    minimumSteps: 2,
    replay: { fingerprint: FINGERPRINT },
  });
  expect(verdictOn(regression, played())).toMatchObject({
    status: 'holds',
    issue: 9,
    fingerprint: FINGERPRINT,
  });
  expect(verdictOn(regression, skipping(1))).toMatchObject({
    status: 'drifted',
  });
});

test('a counterexample that still fails can be kept before the fix exists', () => {
  const regression = promotedCase(FINDING, NAME, failing());
  expect(regression.minimumSteps).toBe(1);
  expect(verdictOn(regression, failing())).toMatchObject({
    status: 'returned',
  });
  expect(verdictOn(regression, failing('f'.repeat(16)))).toMatchObject({
    status: 'broken-differently',
  });
});

test.each([
  ['fails in another way', failing('f'.repeat(16))],
  ['no longer runs any step', skipping(2)],
  [
    'cannot be read',
    played({ verdict: 'incompatible', detail: 'format 9', outcome: null }),
  ],
])('a recording that %s protects nothing and is refused', (_, replay) => {
  expect(() => promotedCase(FINDING, NAME, replay)).toThrow(
    'would protect nothing'
  );
});

test('a case that this checkout cannot play is incompatible, not fixed', () => {
  expect(
    verdictOn(promotedCase(FINDING, NAME, played()), {
      outcome: null,
      detail: 'no target is named services/purse',
    })
  ).toMatchObject({
    status: 'incompatible',
    detail: 'no target is named services/purse',
  });
});
