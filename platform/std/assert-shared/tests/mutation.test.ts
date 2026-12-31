import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('assert package rejects every scripted mutation', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set([
      'ok-skips-false',
      'contains-array-bypass',
      'contains-set-bypass',
      'positive-allows-zero',
      'in-range-upper-bound-off',
      'bounded-length-off-by-one',
      'crash-allows-returning-handler',
      'crash-tells-no-observer',
      'crash-observer-never-stops',
      'crash-observer-keeps-the-crashes',
      'present-allows-null',
    ])
  );
}, 30000);
