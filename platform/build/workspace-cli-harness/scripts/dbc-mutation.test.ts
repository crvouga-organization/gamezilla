import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './dbc-scripted-mutants';

test('DBC static analyzer rejects every scripted mutation to its own rules', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set([
      'allow-tautological-true',
      'allow-side-effect-assert',
      'allow-swallowed-assert',
      'allow-post-use-precondition',
      'allow-uncovered-return-path',
      'allow-unguarded-division',
      'allow-unguarded-state-mutation',
      'skip-returned-classes',
      'skip-unary-updates',
      'allow-spec-only-bypass',
    ])
  );
}, 30000);
