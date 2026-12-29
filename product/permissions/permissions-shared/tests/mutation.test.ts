import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('authorization boundaries detect every scripted mutation', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set([
      'let-mirrors-run-the-space',
      'keep-a-removed-member-connected',
      'omit-owner-check',
      'accept-blank-identities',
      'swap-request-recipient',
      'swap-request-sender',
      'give-player-content-access',
      'give-author-attempt-access',
      'delegate-session-to-host',
      'extend-proof-lifetime',
      'accept-future-proof',
      'accept-invalid-proof-time',
      'skip-export-proof',
      'skip-deletion-proof',
      'allow-undeclared-action',
      'accept-denied-grant',
    ])
  );
}, 30_000);
