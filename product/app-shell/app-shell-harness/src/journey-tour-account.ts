import { expect } from 'bun:test';
import {
  acceptFriendRequest,
  searchUntilAddOffered,
} from '@product/friends-harness/friends-actions';
import {
  openPersonFromSearch,
  sendRequestFromProfile,
} from '@product/friends-harness/person-actions';
import { sharedRelationships } from '@product/friends-harness/shared-relationship-reads';
import { Handles as H } from '@product/test-ids-shared/handles';
import {
  claimActorUsername,
  signInWithGoogle,
} from '@product/test-world-harness/auth-actions';
import {
  backToTabs,
  openSettings,
} from '@product/test-world-harness/shell-actions';
import {
  connectSignInMethod,
  showAccountScreen,
  signInMethodsShown,
} from '@product/test-world-harness/sign-in-method-actions';
import { existing, original } from './journey-account';
import { exportSteps } from './journey-account-closure';
import type { Device } from './journey-app';
import type { AppWorld, Transition } from './journey-route';
import { via } from './journey-route';
import {
  checkout,
  expectEntitlement,
  state,
  viewOffer,
} from './journey-subscription-return';

function link(d: Device): Transition[] {
  const w = d.w;
  return [
    via('Opens Settings', 'App: Settings', async () => {
      await w.s.apply(openSettings, d.id);
      await d.see(H.settingsBilling);
    }),
    via('Opens connected sign-in methods', 'App: Sign-in methods', async () => {
      await w.s.apply(showAccountScreen, d.id);
      expect(await w.s.read(signInMethodsShown, d.id)).toEqual(['google']);
    }),
    via(
      'Connects a different provider with recent account proof',
      'Sign In Methods: Connecting a method',
      async () => {
        await d.see(H.accountLinkProvider('apple'));
        await w.s.apply(connectSignInMethod, d.id, 'apple');
      }
    ),
    via(
      'Provider confirms the connected method',
      'Sign In Methods: Connected methods',
      async () => {
        await w.s.until((s) => signInMethodsShown(s, d.id), {
          maxMs: 15000,
          pred: (x) => x?.includes('apple') === true && x.includes('google'),
        });
        await w.s.apply(backToTabs, d.id);
      }
    ),
  ];
}
function searchForBob(d: Device, bob: string): Transition[] {
  const w = d.w;
  return [
    via('Opens people search', 'App: Friends', async () => {
      await w.s.apply(signInWithGoogle, bob);
      await w.s.apply(claimActorUsername, bob);
      await d.tab(H.tabSearch);
      await d.see(H.searchInput);
    }),
    via(
      'Searches people with an account online',
      'Friends: Search results',
      async () => {
        await w.s.apply(searchUntilAddOffered, d.id, bob, 15000);
        await d.see(H.searchUserResultOpen(bob));
      }
    ),
    via('Opens a matching person', 'Friends: Person to ask', async () => {
      await w.s.apply(openPersonFromSearch, d.id, bob);
      await d.see(H.friendAdd(bob));
    }),
  ];
}

function friend(d: Device): Transition[] {
  const w = d.w;
  const bob = 'bob';
  const accepted = H.notificationsFriendAcceptedCard(bob);
  const notice = (value: string) =>
    w.s.until(() => d.ui.get(accepted).attribute('data-inbox-state'), {
      pred: (x) => x === value,
      maxMs: 15000,
    });
  const relationship = (kind: 'friendships' | 'friendRequests') =>
    w.s.until((s) => sharedRelationships(s, [original, bob]), {
      pred: (r) => r[kind]?.size === 1,
      maxMs: 15000,
    });
  return [
    ...searchForBob(d, bob),
    via(
      'Sends an allowed friend request',
      'Friends: Outgoing request',
      async () => {
        await w.s.apply(sendRequestFromProfile, d.id, bob);
        await relationship('friendRequests');
      }
    ),
    via('BecameFriends', 'Friends: Friend', async () => {
      await w.s.apply(acceptFriendRequest, bob, 'alicia_harbor');
      await relationship('friendships');
      await w.s.apply(backToTabs, d.id);
    }),
    via('Opens Notifications', 'App: Notifications', async () => {
      await d.tab(H.tabNotifications);
      await d.see(accepted);
    }),
    via('Opens an unread notice', 'Inbox: Unread notice', async () => {
      await notice('waiting');
      await d.hit(accepted);
      await d.see(H.friendStatusFriends(bob));
    }),
    via('Reads the notice', 'Inbox: Read notice', async () => {
      await d.hit(H.navBack);
      await d.see(accepted);
      await notice('opened');
    }),
  ];
}
export async function beforePlay(w: AppWorld) {
  const { d, steps, account } = await existing(w);
  const introduction: Transition[] = [
    ...steps,
    ...link(d),
    ...exportSteps(d, account),
    ...viewOffer(d),
    ...checkout(d),
    via(
      'SubscriptionEntitlementStarted',
      ['Access: Subscription entitlement', 'Billing: Trial'],
      async () => {
        await expectEntitlement(d, 'active');
        await state(d, 'trialing');
        await w.s.apply(backToTabs, d.id);
      }
    ),
    ...friend(d),
  ];
  return { d, account, introduction };
}
