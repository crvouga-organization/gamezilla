import {
  addFriend,
  openFriendsList,
  searchUntilAddOffered,
} from '@product/friends-harness/friends-actions';
import {
  chooseInboxList,
  inboxItemState,
  openInboxItem,
} from '@product/friends-harness/inbox-items';
import { openPersonFromSearch } from '@product/friends-harness/person-actions';
import { sharedRelationships } from '@product/friends-harness/shared-relationship-reads';
import { Handles as H } from '@product/test-ids-shared/handles';
import {
  partition,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import {
  claimActorUsername,
  signInWithGoogle,
} from '@product/test-world-harness/auth-actions';
import { existing, original } from './journey-account';
import { type Device, device } from './journey-app';
import type { AppWorld, Path } from './journey-route';
import { type Transition, via } from './journey-route';

const bob = 'bob';
const card = H.notificationsFriendRequestCard(bob);
const accept = H.notificationsFriendRequestAccept(bob);
async function related(
  d: Device,
  kind: 'friendships' | 'friendRequests',
  count: number
) {
  await d.w.s.until((s) => sharedRelationships(s, [original, bob]), {
    pred: (r) => r[kind]?.size === count,
    maxMs: 15000,
  });
}
async function incoming(d: Device) {
  const { w } = d;
  await w.s.apply(signInWithGoogle, bob);
  await w.s.apply(claimActorUsername, bob);
  await w.s.apply(searchUntilAddOffered, bob, 'alicia_harbor', 15000);
  await w.s.apply(addFriend, bob, 'alicia_harbor');
  await related(d, 'friendRequests', 1);
  await d.tab(H.tabNotifications);
  await d.see(card);
}
function makeFriends(d: Device, friend: string): Transition[] {
  const w = d.w;
  return [
    via('Opens people search', 'App: Friends', async () => {
      await d.tab(H.tabSearch);
      await d.see(H.searchInput);
    }),
    via('Receives a friend request', 'Friends: Incoming request', async () => {
      await incoming(d);
    }),
    via(
      'Accepts the friend request',
      'Friends: Accepting a request',
      async () => {
        await d.hit(card);
        await d.hit(accept);
        await d.hidden(accept);
      }
    ),
    via('BecameFriends', 'Friends: Friend', async () => {
      await related(d, 'friendships', 1);
      await w.s.apply(openFriendsList, d.id);
      await d.see(friend);
      await d.hit(friend);
      await d.see(H.friendStatusFriends(bob));
    }),
  ];
}

export async function remove(w: AppWorld): Promise<Path> {
  const { steps, d } = await existing(w);
  const friend = H.friendsListRow(bob);
  return {
    steps: [
      ...steps,
      ...makeFriends(d, friend),
      via(
        'Chooses to remove this friend',
        'Friends: Confirming removal',
        async () => {
          await d.hit('header-overflow-menu');
          await d.hit(H.friendRemove(bob));
          await d.see(H.friendRemoveConfirm(bob));
        }
      ),
      via('FriendshipEnded', 'Friends: Person to ask', async () => {
        await d.hit(H.friendRemoveConfirm(bob));
        await d.hit(H.friendRemoveDone(bob));
        await related(d, 'friendships', 0);
        await w.s.apply(openPersonFromSearch, d.id, bob);
        await d.see(H.friendAdd(bob));
      }),
      via(
        'Returns to the people list',
        'Friends: People and friends',
        async () => {
          await d.hit(H.navBack);
          await w.s.apply(openFriendsList, d.id);
          await d.hidden(friend);
        }
      ),
    ],
    ends: {
      'Friends: People and friends': async () => {
        await related(d, 'friendships', 0);
        await related(d, 'friendRequests', 0);
        await d.hidden(friend);
      },
    },
  };
}
async function notice(d: Device, state: string) {
  await d.w.s.until((s) => inboxItemState(s, d.id, bob), {
    pred: (x) => x === state,
    maxMs: 15000,
  });
}
function retryAcceptance(d: Device): Transition[] {
  const w = d.w;
  return [
    via('Opens Notifications', 'App: Notifications', async () => {
      await incoming(d);
      await notice(d, 'waiting');
    }),
    via('Opens an unread notice', 'Inbox: Unread notice', async () => {
      await w.s.apply(openInboxItem, d.id, bob);
      await notice(d, 'opened');
      await d.see(accept);
    }),
    via(
      'Accepts the notice’s current request',
      'Inbox: Accepting an inbox request',
      async () => {
        await w.s.apply(partition, d.id);
        await d.hit(accept);
      }
    ),
    via('The inbox action fails', 'Inbox: Action failed', async () => {
      await d.text(H.friendRequestRefusal, 'needs a connection');
      await d.see(accept);
      await related(d, 'friendRequests', 1);
      await related(d, 'friendships', 0);
    }),
    via(
      'Tries the inbox action again',
      'Inbox: Accepting an inbox request',
      async () => {
        await w.s.apply(restoreActorConnection, d.id);
        await d.hit(accept);
      }
    ),
  ];
}

export async function archive(w: AppWorld): Promise<Path> {
  const receipt = H.notificationsFriendAcceptedCard('alicia_harbor');
  const sender = () => device(w, bob);
  const { steps, d } = await existing(w);
  return {
    steps: [
      ...steps,
      ...retryAcceptance(d),
      via('BecameFriends', 'Inbox: Read notice', async () => {
        await related(d, 'friendships', 1);
        await d.hidden(card);
        const asker = await sender();
        await asker.tab(H.tabNotifications);
        await asker.see(receipt);
        await asker.hit(receipt);
        await asker.see(H.friendStatusFriends('alicia_harbor'));
        await asker.hit(H.navBack);
        await asker.see(receipt);
        await w.s.until(
          () => asker.ui.get(receipt).attribute('data-inbox-state'),
          { pred: (state) => state === 'opened', maxMs: 15000 }
        );
        await asker.s.session.waitForIdle();
      }),
      via('The notice’s request ends', 'Inbox: Ended request', async () => {
        await related(d, 'friendRequests', 0);
        await d.hidden(accept);
        await d.hidden(card);
        await (await sender()).hidden(accept);
      }),
      via('Archives the ended notice', 'Inbox: Archive', async () => {
        const asker = await sender();
        await asker.hit(H.notificationsCardMenu(receipt));
        await asker.hit(H.notificationsArchive(receipt));
        await w.s.apply(chooseInboxList, bob, 'archived');
        await asker.see(receipt);
        await asker.hidden(accept);
      }),
      via('Returns to the inbox', 'Inbox: Inbox', async () => {
        await w.s.apply(chooseInboxList, bob, 'ordinary');
        await (await sender()).hidden(receipt);
      }),
    ],
    ends: {
      'Inbox: Inbox': async () => {
        const asker = await sender();
        await asker.see(H.notificationsFilterAll);
        await asker.hidden(receipt);
        await d.hidden(card);
        await related(d, 'friendships', 1);
        await related(d, 'friendRequests', 0);
      },
    },
  };
}
