import { expect, test } from 'bun:test';
import {
  inboxAsksToSignIn,
  openInbox,
} from '@product/notifications-harness/notifications-actions';
import { openSpacesTab } from '@product/spaces-harness/space-actions';
import { signInAsked } from '@product/test-world-harness/auth-actions';
import { openHarness } from './open-friends-harness';

// regression: guest-inbox-sign-in-reopens-every-visit
test('opening the inbox as a guest shows the sign-in prompt in the screen and never opens a sign-in dialog', async () => {
  await using s = await openHarness();
  await s.apply(openInbox, 'alice');
  expect(await s.read(inboxAsksToSignIn, 'alice')).toBe(true);
  expect(await s.read(signInAsked, 'alice')).toBe(false);

  await s.apply(openSpacesTab, 'alice');
  await s.apply(openInbox, 'alice');
  expect(await s.read(inboxAsksToSignIn, 'alice')).toBe(true);
  expect(await s.read(signInAsked, 'alice')).toBe(false);
}, 60_000);
