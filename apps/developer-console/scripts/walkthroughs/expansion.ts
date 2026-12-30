import { expect } from '@playwright/test';
import { openTab } from '@product/app-shell-harness/journey-gestures';
import { providerOutage } from '@product/billing-harness/billing-provider-driver';
import { journey, socialRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import { blockContact, fromSpaces } from './actions/account-actions';
import { accounts, friends, open, search } from './actions/people';
import { ranges } from './actions/range';
import { away } from './away';
import { catalogue } from './catalogue';
import { chessLessons } from './chess-lessons';
import { competition } from './competition';
import { continuity } from './continuity';
import { dailyPuzzles } from './daily-puzzles';
import { endings } from './endings';
import { firstUse } from './first-use';
import { guidance } from './guidance';
import { matchedPlay } from './matched-play';
import { offerWalkthroughs } from './monetization';
import { chessRules } from './motifs';
import { openings } from './openings';
import { puzzles } from './puzzles';
import { quickPlay } from './quick-play';
import { recovery } from './recovery';
import { reports } from './reports';
import { signals } from './signals';
import {
  activate,
  expectEntitlement,
  subscription,
  subscriptionWalkthroughs,
} from './subscription';
import { usageLimitsPlans } from './usage-limits';

const outage = subscription([
  'provider-outage',
  'Subscription during a payment provider outage',
  'Complete a real local charge and return to the offer six and eight days after a simulated period end. Restore the provider and check again.',
  ['active', 'unconfirmed', 'grace', 'none', 'recovered'],
  ['unreachable-payment-provider'],
  async (d) => {
    const { a } = await activate(d);
    const fixture = providerOutage(d.stack);
    await fixture.start();
    try {
      for (const day of [6, 8] as const) {
        const entitlement = day === 6 ? 'active' : 'none';
        await d.step(
          ['day-' + day, 'Provider unavailable', 'A'],
          'Reopen the offer ' +
            day +
            ' days after period end with provider reads returning 503',
          'The subscription entitlement is ' +
            entitlement +
            ' and the existing subscription cannot be bought twice',
          async () => {
            const hits = await fixture.hits();
            await fixture.agePeriod(day);
            await a.page.reload();
            await a.attribute(H.billingNotice, 'data-notice', 'unverified');
            await a.see(H.billingCheckAgain);
            await expectEntitlement(a, entitlement);
            await a.absent(H.billingSubscribe);
            await a.verify(
              'The online app attempted a provider read during the outage',
              async () => {
                await expect
                  .poll(fixture.hits, { timeout: 20000 })
                  .toBeGreaterThan(hits);
                return 'The local provider returned HTTP 503';
              }
            );
          }
        );
      }
    } finally {
      await fixture.stop();
    }
    await d.step(
      ['restore', 'Recovery', 'A'],
      'Restore provider access and check the subscription again',
      'The entitlement returns within 30 seconds without a new checkout',
      async () => {
        const retry = a.loc(H.billingCheckAgain);
        if (await retry.isVisible()) await retry.click();
        await expect(a.loc(H.subscriptionEntitlement)).toHaveAttribute(
          'data-entitlement',
          'active',
          { timeout: 30000 }
        );
        await expectEntitlement(a, 'active');
        await a.attribute(H.billingStatus, 'data-state', 'active');
        await a.see(H.billingManage);
        await a.absent(H.billingCheckAgain);
        await a.absent(H.billingSubscribe);
      }
    );
  },
]);
async function introduce(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B'),
    c = d.actor('C');
  await open(d);
  await fromSpaces(d);
  await friends(d);
  await d.step(
    ['mutual', 'Friends', 'BC'],
    'Basil adds Clara and Clara accepts',
    'Basil is friends with both players. Alice has not contacted Clara yet.',
    async () => {
      await search(b, c.handle);
      await b.hit(H.friendAdd(c.handle));
      await c.hit(
        H.notificationsFriendRequestCard(b.handle),
        H.notificationsFriendRequestAccept(b.handle)
      );
      await b.see(H.friendStatusFriends(c.handle));
      await c.absent(H.notificationsFriendRequestCard(a.handle));
    }
  );
  const suggestions = a.loc('recommended-friends-section');
  const add = suggestions.locator('[data-testid^="recommended-friend-add-"]');
  await d.step(
    ['suggested', 'Discovery', 'A'],
    'Alice opens her friends list',
    'Clara is the only suggestion and the list explains the mutual friendship',
    async () => {
      await openTab(a.ui, H.tabProfile);
      await a.hit(H.profileFriendsStats);
      await a.see(H.friendsListRow(b.handle));
      await a.see('recommended-friends-section', c.handle);
      await a.see('recommended-friends-section', '1 mutual friend');
      await expect(add).toHaveCount(1);
    }
  );
  await d.step(
    ['introduction', 'Discovery', 'A'],
    'Send a request from the suggestion',
    'Clara receives Alice’s request. Basil remains Clara’s friend.',
    async () => {
      await add.click();
      await c.see(H.notificationsFriendRequestCard(a.handle));
      await expect(add).toHaveCount(0);
      await b.see(H.friendStatusFriends(c.handle));
    }
  );
}

async function reportPlayer(d: Director) {
  await accounts(d);
  await friends(d);
  await blockContact(d, 'harassment');
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['separated', 'Safety', 'AB'],
    'Alice checks her friends list while Basil searches again',
    'Alice’s list is empty and Basil can no longer find Alice',
    async () => {
      await a.hit(H.friendBlockDone(b.handle));
      await openTab(a.ui, H.tabProfile);
      await a.hit(H.profileFriendsStats);
      await a.see(H.friendsEmpty);
      await a.absent(H.friendsListRow(b.handle));
      await openTab(b.ui, H.tabSearch);
      await b.ui.get(H.searchInput).input('alice');
      await b.see(H.searchEmpty);
      await b.absent(H.searchUserResult(a.handle));
    }
  );
}
const introductions: Plan[] = [
  {
    spec: journey({
      id: 'first-play',
      title: 'Meet through a mutual friend',
      description:
        'Three guests sign in from Spaces, name their profiles and connect through a mutual friend suggestion.',
      features: ['social', 'auth', 'spaces'],
      roles: ['New player', 'Mutual friend', 'Suggested player'],
      routes: ['/', ...socialRoutes, '/profile/friends'],
      states: [
        'sign-in',
        'profile setup',
        'mutual friends',
        'suggestion',
        'pending request',
      ],
      sources: ['friends/first-play'],
    }),
    perform: introduce,
  },
  {
    spec: journey({
      id: 'report-player',
      title: 'Report harassment and block a player',
      description:
        'Alice confirms a harassment report and sees it queued. Check the loss of contact on both devices. Server storage and device data privacy are checked by the functional suite.',
      features: ['social', 'auth'],
      roles: ['Reporter', 'Blocked player'],
      routes: [...socialRoutes, '/profile/friends', '/profile/user/:userId'],
      states: [
        'friends',
        'confirmation',
        'report queued',
        'blocked',
        'empty search',
      ],
      sources: ['friends/report-player'],
    }),
    perform: reportPlayer,
  },
];

export const expansion = [
  ranges,
  outage,
  ...reports,
  ...introductions,
  ...continuity,
  ...catalogue,
  ...puzzles,
  ...endings,
  ...guidance,
  ...firstUse,
  ...quickPlay,
  ...chessLessons,
  ...dailyPuzzles,
  ...signals,
  ...matchedPlay,
  ...recovery,
  ...subscriptionWalkthroughs,
  ...offerWalkthroughs,
  ...usageLimitsPlans,
  ...competition,
  ...away,
  openings,
  chessRules,
];
