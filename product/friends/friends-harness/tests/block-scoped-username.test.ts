import { expect, test } from 'bun:test';
import {
  blockPerson,
  openPersonFromSearch,
} from '@product/friends-harness/person-actions';
import { sharedBlockStored } from '@product/friends-harness/relationship-reads';
import { ageUsername } from '@product/profile-harness/age-username';
import { scenarioAction } from '@product/test-world-harness/actor-ui';
import {
  claimActorUsername,
  signInWithGoogle,
} from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import '@product/profile-harness/profile.steps';
import { matchStep } from '@platform/gherkin-shared/registry';
import { readProfileTabUsername } from '@product/profile-harness/profile-ui-reads';
import { openHarness } from './open-friends-harness';

function withStackTag(s: ProductHarness): ProductHarness {
  const ports = {
    ...s.session.ports,
    http: {
      kind: 'stack' as const,
      origin: '',
      billingOrigin: '',
      idpOrigins: { google: '', apple: '' },
      accountTag: '995ee9d9',
    },
  };
  return { ...s, session: { ...s.session, ports } };
}

// regression: block-scoped-username
test('Bob claims his shared-stack name once and Alice blocks that profile', async () => {
  await using s = await openHarness();
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(signInWithGoogle, 'bob');
  await s.apply(ageUsername, 'bob');
  const alice = await s.read(accountIdOf, 'alice');
  const bob = await s.read(accountIdOf, 'bob');
  if (alice === null || bob === null)
    throw new Error('Both accounts must be signed in');

  await s.apply(
    scenarioAction({
      name: 'claimBobOnSharedStack',
      act: (surface) => claimActorUsername.act(withStackTag(surface), 'bob'),
    })
  );
  await s.apply(backToTabs, 'bob');
  expect(await s.read(readProfileTabUsername, 'bob')).toBe('bob_995ee9d9');

  const calls: string[] = [];
  const run: OpenHarness = {
    ...s,
    read: (read, ...args) =>
      s.read((surface) => read(withStackTag(surface), ...args)),
    apply: (action, ...args) => {
      calls.push(action.name);
      return s.apply(action, ...args);
    },
  };
  const step = matchStep("Bob's username is @bob");
  if (step.kind !== 'match') throw new Error(step.kind);
  const memo = new Map<string, unknown>();
  await step.definition.body({ s: run, memo }, ...step.args);
  expect(memo.get('username:bob')).toBe('bob_995ee9d9');
  expect(calls).not.toContain('submitUsername');

  await s.apply(
    scenarioAction({
      name: 'blockBobOnSharedStack',
      act: async (surface) => {
        const scoped = withStackTag(surface);
        await Promise.resolve(openPersonFromSearch.act(scoped, 'alice', 'bob'));
        await Promise.resolve(blockPerson.act(scoped, 'alice', 'bob'));
      },
    })
  );
  expect(
    await s.until((surface) => sharedBlockStored(surface, alice, bob))
  ).toBe(true);
});
