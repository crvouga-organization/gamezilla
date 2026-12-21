import { expect, test } from 'bun:test';
import {
  type FriendRequestSteps,
  type NamedFriendSteps,
  prepareNamedFriendWith,
  setupFriendRequestWith,
} from '@libs/friends-harness-ts/setup-friend-request';

const OFFLINE_REFUSAL = 'Offline Alice cannot change her existing username';

test('an existing offline friend name requires no setup mutation', async () => {
  // regression: named-friend-offline-profile-read
  const applied: string[] = [];
  const steps: NamedFriendSteps = {
    needsSignIn: () => Promise.resolve(false),
    signIn: () => Promise.reject(new Error(OFFLINE_REFUSAL)),
    backToTabs: () =>
      new Promise<void>((resolve) => {
        applied.push('backToTabs');

        resolve();
      }),
    username: (actor) => Promise.resolve(actor),
    profileTabUsername: (actor) => Promise.resolve(actor),
    editUsername: () => Promise.reject(new Error(OFFLINE_REFUSAL)),
  };
  await prepareNamedFriendWith(steps, 'alice');
  expect(applied).toEqual(['backToTabs']);
});

// regression: friend-request-before-shared-username
test("the sender's and recipient's new names are shared before search and the inbox use them", async () => {
  const shared = new Map<string, string>();
  let device = '';
  let waiting = false;
  const sharedName = () => shared.get(device) ?? '';
  const steps: FriendRequestSteps = {
    needsSignIn: () => Promise.resolve(false),
    signIn: () => Promise.resolve(),
    backToTabs: () => Promise.resolve(),
    username: (actor) => Promise.resolve(actor + '_03a863c3'),
    profileTabUsername: () => Promise.resolve(''),
    editUsername: (actor) =>
      new Promise<void>((resolve) => {
        device = actor;

        resolve();
      }),
    waitForSharedName: (_actor, pred) =>
      new Promise<void>((resolve) => {
        if (waiting) {
          resolve();
          return;
        }
        expect(pred(sharedName())).toBe(false);
        shared.set(device, device + '_03a863c3');
        expect(pred(sharedName())).toBe(true);

        resolve();
      }),
    search: () =>
      new Promise<void>((resolve) => {
        expect([...shared.keys()]).toEqual(['alice', 'bob']);
        waiting = true;

        resolve();
      }),
    addFriend: () => Promise.resolve(),
    waitForPendingRequest: () => Promise.resolve(),
  };
  await setupFriendRequestWith(steps, 'alice', 'bob');
  expect(waiting).toBe(true);
});
