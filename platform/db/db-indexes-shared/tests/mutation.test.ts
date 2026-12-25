import { expect, test } from 'bun:test';
import { verifyMutations } from '@platform/property-shared/mutation-runner';
import { campaign } from './scripted-mutants';

test('index retirement protects live data under every scripted mutation', () => {
  expect(verifyMutations(campaign)).toEqual(
    new Set([
      'unique-imposter',
      'ignore-usage-during-retirement',
      'ignore-stats-reset',
      'orphan-plan-lease',
      'retire-replacement',
      'ignore-lease-takeover',
      'stale-usage-write',
      'reuse-lost-lease',
      'erase-new-owner-meta',
      'deprecate-after-repair',
      'create-without-repair',
      'keep-primary-led-index',
      'drop-both-twins',
      'forget-window-handover',
      'scan-restarts-shadow',
      'trust-planned-handover',
    ])
  );
}, 30_000);
