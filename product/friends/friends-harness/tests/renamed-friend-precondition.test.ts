import { expect, test } from 'bun:test';
import { ageUsername } from '@product/profile-harness/age-username';
import '@product/friends-harness/friends.steps';
import { friendRowVisible } from '@product/friends-harness/friends-ui-reads';
import { setupFriendsPair } from '@product/friends-harness/setup-friends-pair';
import {
  openProfileEdit,
  setUsername,
} from '@product/profile-harness/profile-actions';
import { matchStep } from '@platform/gherkin-shared/registry';
import { openHarness } from './open-friends-harness';

// regression: renamed-friend-precondition
test('a friends-list precondition recognizes Bob after his rename', async () => {
  await using s = await openHarness();
  await setupFriendsPair(s);
  await s.apply(ageUsername, 'bob');
  await s.apply(openProfileEdit, 'bob');
  await s.apply(setUsername, 'bob', 'chess_cheater');
  const step = matchStep('Alice is viewing their friends list with Bob in it');
  if (step.kind !== 'match') throw new Error(`Precondition is ${step.kind}`);
  const memo = new Map([['username:bob', 'chess_cheater']]);
  await step.definition.body({ s, memo }, ...step.args);
  expect(await s.read(friendRowVisible, 'alice', 'chess_cheater')).toBe(true);
});
