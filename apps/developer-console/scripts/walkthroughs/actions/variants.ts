import { expect } from '@playwright/test';
import {
  expectDefaultDinosaur,
  expectNoSearchResults,
  searchPeople,
  signOut,
  tryDinosaur,
} from '@product/app-shell-harness/account-gestures';
import { expectOfferPrices } from '@product/app-shell-harness/billing-gestures';
import {
  openTab,
  stopActiveSpace,
} from '@product/app-shell-harness/journey-gestures';
import {
  journey,
  socialRoutes,
  spaceRoutes,
} from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import { chooseGlobalMenuItem } from '@product/test-world-harness/driver-gestures';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { accounts, friends, open, request } from './people';
import { host, join, pair, presence, queue } from './play';

export async function hosting(d: Director, ids = d.all, prepare = open) {
  await prepare(d);
  await d.step(
    ['host', 'Spaces', ids],
    'Start a space on each host device',
    'Host controls and the game menu appear',
    () => d.together(ids, host)
  );
}
export const variants: Plan[] = [
  {
    spec: journey({
      id: 'crowd',
      title: 'A busy space',
      description:
        'Two guests arrive at once. One leaves and the other reconnects before closure.',
      features: ['spaces', 'presence'],
      roles: ['Host', 'Departing guest', 'Returning guest'],
      states: ['simultaneous join', 'leave', 'offline', 'recovery', 'closed'],
      routes: spaceRoutes,
      sources: [
        'spaces/space-live-presence',
        'spaces/space-guest-leave',
        'spaces/space-disconnect-reconnect',
        'spaces/space-stop',
      ],
    }),
    async perform(d) {
      const a = d.actor('A'),
        b = d.actor('B'),
        c = d.actor('C');
      await hosting(d, 'A');
      const guests = d.all.slice(1);
      await d.step(
        ['join', 'People', guests],
        'Follow one link simultaneously',
        'Everyone sees all members and only Alice can stop the space',
        async () => {
          await d.together(guests, (p) => join(p, a));
          await d.together(d.all, (p) => presence(p, d.players.length));
        }
      );
      await d.together(d.all, (p) => p.hit(H.spaceMembersClose));
      await d.step(
        ['leave', 'People', 'B'],
        'Ask to leave',
        'Departure requires confirmation',
        async () => {
          await b.hit(H.spaceLeave);
          await b.see(H.spaceLeaveConfirm);
        }
      );
      await d.step(
        ['left', 'People', 'B'],
        'Confirm and return to the join screen',
        'Basil can rejoin. The host sees one fewer member.',
        async () => {
          await b.hit(H.spaceLeaveConfirm, H.spaceMutationDismiss);
          await b.see(H.spaceJoin);
          await presence(a, d.players.length - 1);
        }
      );
      await a.hit(H.spaceMembersClose);
      await reconnect(d, a, c);
      await d.step(
        ['close', 'People', 'A'],
        'Stop hosting',
        'The remaining guests see closure',
        async () => {
          await stopActiveSpace(a.ui);
          await d.together(guests.slice(1), (p) => p.see(H.spaceStopped));
        }
      );
    },
  },
  {
    spec: journey({
      id: 'decline',
      title: 'A declined request',
      description:
        'Basil declines an incoming request. Alice checks the changed relationship.',
      features: ['social', 'auth'],
      roles: ['Sender', 'Recipient'],
      states: ['pending', 'withdrawn', 'declined', 'refused'],
      routes: socialRoutes,
      sources: [
        'friends/friend-request-decline-cancel',
        'friends/friend-request-inbox',
        'friends/people-search',
      ],
    }),
    async perform(d) {
      await accounts(d);
      await request(d);
      const a = d.actor('A'),
        b = d.actor('B');
      await d.step(
        ['cancel', 'Friends', 'A'],
        'Withdraw the first request',
        'The invitation disappears on both devices',
        async () => {
          await a.hit(H.friendCancel(b.handle));
          await a.see(H.friendAdd(b.handle));
          await b.absent(H.notificationsFriendRequestCard(a.handle));
        }
      );
      await d.step(
        ['again', 'Friends', 'A'],
        'Send a second request',
        'Cancellation permits another invitation',
        async () => {
          await a.hit(H.friendAdd(b.handle));
          await b.see(H.notificationsFriendRequestCard(a.handle));
        }
      );
      await refuse(d, a, b);
    },
  },
  {
    spec: journey({
      id: 'remove',
      title: 'Ending a friendship',
      description: 'Review a friend’s profile and end the friendship.',
      features: ['social'],
      roles: ['Sender', 'Recipient'],
      states: ['friends', 'profile', 'confirmation', 'removed'],
      routes: socialRoutes,
      sources: ['friends/friend-remove', 'friends/friend-profile'],
    }),
    async perform(d) {
      await accounts(d);
      await friends(d);
      const a = d.actor('A'),
        b = d.actor('B');
      await d.step(
        ['profile', 'Friends', 'A'],
        'Open Basil from the friends list',
        'His profile confirms the friendship',
        async () => {
          await openTab(a.ui, H.tabProfile);
          await a.hit(H.profileFriendsStats, H.friendsListRow(b.handle));
          await a.see(H.friendStatusFriends(b.handle));
        }
      );
      await d.step(
        ['confirm', 'Friends', 'A'],
        'Choose remove friend',
        'Alice can cancel before removing Basil',
        async () => {
          await a.page
            .getByRole('button', { name: 'More', exact: true })
            .click();
          await a.hit(H.friendRemove(b.handle));
          await a.see(H.friendRemoveConfirm(b.handle));
          await a.see(H.friendRemoveCancel(b.handle));
        }
      );
      await d.step(
        ['removed', 'Friends', 'A'],
        'Confirm removal',
        'Alice sees success and Basil can send a new request',
        async () => {
          await a.hit(H.friendRemoveConfirm(b.handle));
          await a.see(H.friendRemoveSuccess(b.handle));
          await b.see(H.friendAdd(a.handle));
          await b.absent(H.friendStatusFriends(a.handle));
        }
      );
    },
  },
  {
    spec: journey({
      id: 'solo',
      title: 'Two independent hosts',
      description:
        'Two solo hosts share a blitz game and one resigns after both sides move.',
      features: ['games', 'matchmaking'],
      roles: ['First host', 'Second host'],
      states: ['waiting', 'matched', 'playing', 'resignation'],
      routes: spaceRoutes,
      sources: ['journeys/multiplayer-game'],
    }),
    async perform(d) {
      await hosting(d);
      await queue(d, d.all);
      await pair(d, 'B');
    },
  },
  {
    spec: journey({
      id: 'cancel',
      title: 'Leave the queue',
      description: 'A solo player stops searching before anyone joins.',
      features: ['matchmaking', 'spaces'],
      roles: ['Solo host'],
      states: ['eligible', 'waiting', 'cancelled'],
      routes: spaceRoutes,
      sources: ['play/finding-an-opponent'],
    }),
    async perform(d) {
      await hosting(d);
      await queue(d, d.all);
      const a = d.actor('A');
      await d.step(
        ['cancel', 'Matchmaking', 'A'],
        'Go back to stop searching',
        'The host can search again without a game starting',
        async () => {
          await a.hit(H.navBack);
          await a.see(H.gameChoices);
          await a.absent('multiplayer-waiting');
          await a.absent('multiplayer-game');
        }
      );
    },
  },
  {
    spec: journey({
      id: 'account',
      title: 'A returning player',
      description:
        'Choose a name and preview a dinosaur, reload the signed-in profile, then sign out on a phone.',
      features: ['auth', 'account'],
      roles: ['Returning player'],
      states: ['consent', 'empty', 'avatar', 'saved', 'reload', 'signed out'],
      routes: ['/profile', '/profile/edit', '/profile/avatar', '/more/account'],
      sources: ['profile/sign-in', 'profile/profile-edit', 'profile/sessions'],
      device: 'mobile',
      theme: 'dark',
    }),
    async perform(d) {
      await accounts(d);
      const p = d.actor('A');
      await d.step(
        ['empty', 'Discovery', 'A'],
        'Search for a missing name',
        'An empty result replaces the loading indicator',
        async () => {
          await searchPeople('nobody_here')(p.ui);
          await expectNoSearchResults(p.ui);
          await p.see(H.searchEmpty);
        }
      );
      await d.step(
        ['avatar', 'Profile', 'A'],
        'Try a dinosaur look',
        'The preview stays private and the default dinosaur is unchanged',
        async () => {
          await tryDinosaur()(p.ui);
          await expectDefaultDinosaur()(p.ui);
          await p.see(H.profileAvatarSave);
        }
      );
      await d.step(
        ['return', 'Profile', 'A'],
        'Reopen the application',
        'Alice retains her identity after refresh',
        async () => {
          await p.page.reload();
          await openTab(p.ui, H.tabProfile);
          await p.see(H.profileDisplayUsername, p.handle);
        }
      );
      await d.step(
        ['logout', 'Account', 'A'],
        'Sign out on this device',
        'The guest can sign in and the account controls disappear',
        async () => {
          await signOut(p.ui);
          await p.see(H.accountSignIn);
          await p.absent(H.accountSignOut);
        }
      );
    },
  },
  {
    spec: journey({
      id: 'settings',
      title: 'Explore as a guest',
      description:
        'Inspect guest restrictions, appearance and version settings on a tablet.',
      features: ['navigation', 'account'],
      roles: ['Guest'],
      states: ['restricted', 'settings', 'theme', 'about'],
      routes: ['/search', '/more', '/more/about'],
      sources: ['journeys/first-opening'],
      device: 'tablet',
    }),
    async perform(d) {
      await open(d);
      const p = d.actor('A');
      await d.step(
        ['gate', 'Discovery', 'A'],
        'Try to find people',
        'Search requires an account',
        async () => {
          await searchPeople('nobody_here')(p.ui);
          await p.verify(
            'Sign in required',
            async () =>
              await p.page.getByText('Sign in to search for people').innerText()
          );
        }
      );
      await d.step(
        ['settings', 'Preferences', 'A'],
        'Open settings from the global menu',
        'Billing and about are available to guests',
        async () => {
          await chooseGlobalMenuItem(p.ui, H.globalMenuSettings, 12000);
          await p.see(H.settingsBilling);
          await p.see(H.settingsAbout);
        }
      );
      await appearance(d, p);
      await d.step(
        ['about', 'Preferences', 'A'],
        'Find the app version',
        'The app identifies its build',
        async () => {
          await p.hit(H.settingsAbout);
          await p.see(H.aboutVersion);
        }
      );
    },
  },
  {
    spec: journey({
      id: 'offer-prices',
      title: 'Compare billing intervals',
      description: 'Inspect the advertised prices without starting a purchase.',
      features: ['account'],
      roles: ['Guest'],
      states: ['offer', 'pricing'],
      routes: ['/more/billing'],
      sources: ['billing/subscription-offer'],
      device: 'desktop',
    }),
    async perform(d) {
      await open(d);
      const a = d.actor('A');
      await d.step(
        ['settings', 'Subscription', 'A'],
        'Open settings',
        'Billing is available',
        async () => {
          await chooseGlobalMenuItem(a.ui, H.globalMenuSettings, 12000);
          await a.see(H.settingsBilling);
          await a.ui.get(H.settingsBilling).wait('enabled');
        }
      );
      await d.step(
        ['offer', 'Subscription', 'A'],
        'View the subscription offer',
        'Both prices match the offer',
        async () => {
          await a.loc(H.settingsBilling).press('Enter');
          await a.see(H.billingPricing);
          await expectOfferPrices(a.ui);
          await a.absent(H.billingSubscribe);
        }
      );
    },
  },
];

async function reconnect(d: Director, a: Player, c: Player) {
  await d.step(
    ['offline', 'Connection', 'C'],
    'Disconnect Clara’s browser',
    'Only Clara goes offline',
    async () => {
      await c.page.context().setOffline(true);
      await c.see(H.statusConnectionMissing);
      await a.absent(H.statusConnectionMissing);
    }
  );
  await d.step(
    ['online', 'Connection', 'C'],
    'Reconnect to the space',
    'The connection warning clears and guest permissions return',
    async () => {
      await c.page.context().setOffline(false);
      await c.absent(H.statusConnectionMissing);
      await c.see(H.spaceLeave);
    }
  );
  await d.step(
    ['refresh', 'Connection', 'C'],
    'Reload the guest device',
    'Subscription survives refresh',
    async () => {
      await c.page.reload();
      await c.see(H.spaceLeave);
      await presence(c, d.players.length - 1);
    }
  );
  await c.hit(H.spaceMembersClose);
}
async function refuse(d: Director, a: Player, b: Player) {
  await d.step(
    ['decline', 'Friends', 'B'],
    'Decline the request',
    'The decision disappears and Alice can send a new request',
    async () => {
      await b.hit(
        H.notificationsFriendRequestCard(a.handle),
        H.notificationsFriendRequestDecline(a.handle)
      );
      await b.absent(H.notificationsFriendRequestDecline(a.handle));
      await a.see(H.friendAdd(b.handle));
      await a.absent(H.friendStatusFriends(b.handle));
    }
  );
  await d.step(
    ['refused', 'Friends', 'A'],
    'Ask again after the decline',
    'A recent decline prevents another invitation',
    async () => {
      await a.hit(H.friendAdd(b.handle));
      await a.verify('The cooldown keeps the decision private', async () => {
        const title = a.page.getByText('Friend request not sent', {
          exact: true,
        });
        const message = a.page.getByText(
          'Please wait before sending another friend request.',
          { exact: true }
        );
        await expect(title).toBeVisible({ timeout: 15_000 });
        await expect(message).toBeVisible();
        await expect(a.page.getByText(/recently declined/i)).toHaveCount(0);
        return message.innerText();
      });
      await b.absent(H.notificationsFriendRequestCard(a.handle));
    }
  );
}
async function appearance(d: Director, p: Player) {
  await d.step(
    ['theme', 'Preferences', 'A'],
    'Change appearance to dark',
    'The appearance control reflects dark mode',
    async () => {
      const dark = p.page.getByRole('radio', { name: 'Dark', exact: true });
      await dark.click();
      await p.verify('Dark mode selected', async () => {
        await expect(dark).toBeChecked();
        await expect(p.page.locator('html')).toHaveCSS('color-scheme', 'dark');
        return 'Dark';
      });
    }
  );
}

export function mobilePlans(plans: Plan[]): Plan[] {
  const journeys = ['solo', 'live', 'table-draw', 'casual-match', 'standings'];
  return journeys.map((id) => {
    const base = plans.find((p) => p.spec.id === id);
    if (!base) throw Error('Unknown responsive journey ' + id);
    const device = id === 'table-draw' ? 'tablet' : 'mobile';
    const label = device === 'tablet' ? 'Tablet' : 'Phone';
    return {
      perform: base.perform,
      spec: {
        ...base.spec,
        id: id + '-' + device,
        title: label + ' · ' + base.spec.title,
        device,
        theme: 'dark',
        sources: [...base.spec.sources, 'app-shell/device-layouts'],
      },
    };
  });
}
