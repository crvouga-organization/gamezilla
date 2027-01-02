import { signOut } from '@product/app-shell-harness/account-gestures';
import { startGoogleSignIn } from '@product/app-shell-harness/anonymous-gestures';
import { inviteToBlack } from '@product/app-shell-harness/game-session-journey';
import { openTab } from '@product/app-shell-harness/journey-gestures';
import { tapFindOpponent } from '@product/app-shell-harness/multiplayer-journey';
import { chooseMultiplayerTimeControl } from '@product/app-shell-harness/multiplayer-time-control-gesture';
import { journey, spaceRoutes } from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import { chooseGlobalMenuItem } from '@product/test-world-harness/driver-gestures';
import { harnessIdpAccountId } from '@product/test-world-harness/idp';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import { seeSpaceEnd } from '../space-end';
import { grantAccess } from './account-actions';
import { seeSearchClock } from './match-board';
import { accounts, open } from './people';
import { join, queue } from './play';
import { accountPrivacyChoices } from './privacy';
import { hosting } from './variants';

export const decisions: Plan[] = [
  {
    spec: journey({
      id: 'denied',
      title: 'Decline sign-in',
      description:
        'Decline the local identity provider request and inspect the return to the guest account.',
      features: ['auth', 'account'],
      roles: ['Guest'],
      states: ['consent', 'failure', 'signed out'],
      routes: ['/more/account', '/sso-callback'],
      sources: ['profile/sign-in-abandoned'],
    }),
    async perform(d) {
      await open(d);
      const p = d.actor('A');
      await d.step(
        ['consent', 'Sign-in', 'A'],
        'Choose a Google account',
        'The identity provider offers a choice',
        async () => {
          await startGoogleSignIn(p.ui);
          await p.hit('oauth-mock-account-' + harnessIdpAccountId(p.email));
          await p.see('oauth-mock-deny');
        }
      );
      await d.step(
        ['deny', 'Sign-in', 'A'],
        'Deny access',
        'The app reports an unsuccessful sign-in without starting a session',
        async () => {
          await p.hit('oauth-mock-deny');
          await p.see(H.authSignInFailed);
          await p.absent(H.accountSignOut);
        }
      );
    },
  },
  {
    spec: journey({
      id: 'invitation',
      title: 'Declining a chess seat',
      description: 'A guest declines an invitation and remains in the space.',
      features: ['games', 'spaces'],
      roles: ['Host', 'Invited guest'],
      states: ['invited', 'declined', 'guest'],
      routes: spaceRoutes,
      sources: ['journeys/game-session'],
    }),
    async perform(d) {
      await hosting(d, 'A');
      const a = d.actor('A'),
        b = d.actor('B');
      await d.step(
        ['join', 'Spaces', 'B'],
        'Follow Alice’s link',
        'Basil joins as a guest',
        () => join(b, a)
      );
      await d.step(
        ['invite', 'Table game', 'A'],
        'Offer the black pieces',
        'The invitation offers two choices',
        async () => {
          await inviteToBlack(a.ui);
          await b.see('game-session-black-accept');
          await b.see('game-session-black-decline');
        }
      );
      await d.step(
        ['decline', 'Table game', 'B'],
        'Decline the seat',
        'The host sees no pending invitation. The guest remains in the space.',
        async () => {
          await b.hit('game-session-black-decline');
          await b.absent('game-session-black-accept');
          await a.absent('game-session-black-invited');
          await seeSpaceEnd(b, 'leave');
        }
      );
    },
  },
  {
    spec: journey({
      id: 'clocks',
      title: 'Separate clock pools',
      description:
        'Two hosts seek chess with different clocks and withdraw independently.',
      features: ['matchmaking', 'games'],
      roles: ['Five-minute host', 'Three-minute host'],
      states: ['eligible', 'waiting', 'incompatible', 'cancelled'],
      routes: spaceRoutes,
      sources: ['play/finding-an-opponent-clock-choices'],
    }),
    async perform(d) {
      await hosting(d);
      await queue(d, 'AB');
      const a = d.actor('A'),
        b = d.actor('B');
      await d.step(
        ['short', 'Matchmaking', 'B'],
        'Choose three minutes instead',
        'A different clock keeps the searches separate',
        async () => {
          await chooseMultiplayerTimeControl(b.ui, '3+0');
          await tapFindOpponent(b.ui);
          await seeSearchClock(b, '3+0');
          await seeSearchClock(a, '5+0');
        }
      );
      await d.step(
        ['leave', 'Matchmaking', 'B'],
        'Cancel the shorter search',
        'The five-minute search continues',
        async () => {
          await b.hit(H.navBack);
          await b.see(H.spaceModes);
          await a.see('multiplayer-waiting');
          await a.absent('multiplayer-game');
        }
      );
      await d.step(
        ['cancel', 'Matchmaking', 'A'],
        'Go back to stop searching',
        'Both hosts can search again',
        async () => {
          await a.hit(H.navBack);
          await d.together('AB', (p) => p.see(H.spaceModes));
        }
      );
    },
  },
  {
    spec: journey({
      id: 'legal',
      title: 'About and privacy',
      description:
        'Open the app information and follow its legal document links.',
      features: ['navigation', 'account'],
      roles: ['Reader'],
      states: ['about', 'privacy', 'terms'],
      routes: ['/more', '/more/about', '/privacy', '/terms'],
      sources: ['app-shell/legal-documents'],
      device: 'mobile',
    }),
    async perform(d) {
      await open(d);
      const p = d.actor('A');
      await d.step(
        ['settings', 'Information', 'A'],
        'Open settings',
        'The About entry is available',
        async () => {
          await chooseGlobalMenuItem(p.ui, H.globalMenuSettings, 12000);
          await p.see(H.settingsAbout);
        }
      );
      await d.step(
        ['about', 'Information', 'A'],
        'Open About',
        'Both policies are linked',
        async () => {
          await p.hit(H.settingsAbout);
          await p.see('about-privacy');
          await p.see('about-terms');
        }
      );
      await d.step(
        ['privacy', 'Information', 'A'],
        'Read the privacy policy',
        'The privacy page opens',
        async () => {
          await p.hit('about-privacy');
          await p.see('legal-privacy');
        }
      );
      await d.step(
        ['terms', 'Information', 'A'],
        'Follow the terms link',
        'The terms page opens',
        async () => {
          await p.page
            .getByText('Terms of Service', { exact: true })
            .filter({ visible: true })
            .last()
            .click();
          await p.see('legal-terms');
        }
      );
    },
  },
];

const diagnosticsPages = [
  ['performance', 'Live performance', '/more/performance', 'perf-live-metrics'],
  ['sync', 'Sync status', '/more/sync', 'sync-online'],
  [
    'connection',
    'Troubleshooting',
    '/more/troubleshooting',
    'connection-check-again',
  ],
  [
    'legacy',
    'Old server status bookmark',
    '/more/server-status',
    'connection-check-again',
  ],
  ['sound', 'Old sound settings bookmark', '/more/sound', H.settingsAbout],
] as const;
decisions.push({
  spec: journey({
    id: 'diagnostics',
    title: 'Connection and device health',
    description:
      'Open diagnostic bookmarks, follow legacy settings links and recover from an unknown address.',
    features: ['navigation', 'settings'],
    roles: ['Guest'],
    states: ['metrics', 'synchronizing', 'connected', 'redirect', 'not found'],
    routes: [...diagnosticsPages.map((p) => p[2]), '/more/client-config'],
    sources: ['app-shell/app-addresses', 'app-shell/app-shell'],
  }),
  async perform(d) {
    await open(d);
    const a = d.actor('A');
    for (const [id, title, path, control] of diagnosticsPages) {
      await d.step(
        [id, 'Bookmarks', 'A'],
        title,
        id === 'performance'
          ? 'Enabling the monitor reveals live metrics'
          : title + ' is available',
        async () => {
          await a.goto(path);
          if (id === 'performance') await a.hit('perf-hud-switch');
          await a.see(control);
          if (id === 'legacy' || id === 'sound')
            await a.verify('The old address redirects', async () => {
              await a.page.waitForURL(
                new URL(
                  id === 'sound' ? '/more' : '/more/troubleshooting',
                  d.stack.web
                ).href
              );
              return new URL(a.page.url()).pathname;
            });
        }
      );
      if (id === 'performance') await a.hit('perf-hud-switch');
    }
    await d.step(
      ['config', 'Bookmarks', 'A'],
      'Inspect client capabilities',
      'The client lists available features and the live updates service',
      async () => {
        await a.goto('/more/client-config');
        await a.verify(
          'Service configuration loaded',
          async () =>
            await a.page
              .getByText('Live updates', { exact: true })
              .first()
              .innerText()
        );
      }
    );
    await unknownAddress(d);
  },
});
decisions.push({
  spec: journey({
    id: 'privacy',
    title: 'What other people can see',
    description:
      'Review profile visibility, device access and personal data options using a local account.',
    features: ['auth', 'account', 'navigation'],
    roles: ['Account owner'],
    states: [
      'signed in',
      'current device',
      'profile',
      'social privacy',
      'export options',
      'deletion review',
    ],
    routes: [
      '/more/account',
      '/more/account/providers',
      '/more/account/devices',
      '/more/account/device/:deviceId',
      '/profile/details',
      '/profile/social-privacy',
      '/profile/privacy',
    ],
    sources: [
      'auth/sign-in-methods',
      'profile/sessions',
      'profile/profile-edit',
      'profile/personal-data-export',
      'profile/account-deletion',
      'app-shell/account-closure',
    ],
  }),
  async perform(d) {
    await accounts(d);
    const a = d.actor('A');
    await d.step(
      ['provider', 'Account', 'A'],
      'Open the old sign-in methods bookmark',
      'Account settings identify Alice’s Google account',
      async () => {
        await a.goto('/more/account/providers');
        await a.see(H.accountSignInMethod('google'), a.email);
        await a.page.waitForURL(new URL('/more/account', d.stack.web).href);
      }
    );
    await d.step(
      ['devices', 'Account', 'A'],
      'View signed-in devices',
      'This device is marked as current',
      async () => {
        await a.hit(H.accountDevices);
        await a.see(H.accountDeviceCurrent);
      }
    );
    await d.step(
      ['device', 'Account', 'A'],
      'Open this device',
      'The page identifies the current device',
      async () => {
        await a.loc(H.accountDeviceCurrent).click();
        await a.page.waitForURL('**/more/account/device/*');
        await a.see(H.accountDeviceCurrent);
      }
    );
    await privacyChoices(d);
  },
});
async function unknownAddress(d: Director) {
  const a = d.actor('A');
  await d.step(
    ['missing', 'Navigation', 'A'],
    'Follow an unknown address',
    'The page explains how to get back',
    async () => {
      await a.goto('/missing-walkthrough-page');
      await a.see(H.routeNotFound);
      await a.see(H.routeNotFoundAction);
    }
  );
  await d.step(
    ['back', 'Navigation', 'A'],
    'Return to the app',
    'The error page gives way to the product',
    async () => {
      await a.hit(H.routeNotFoundAction);
      await a.absent(H.routeNotFound);
      await a.see(H.spaceStart);
    }
  );
}
async function privacyChoices(d: Director) {
  const a = d.actor('A');
  await d.step(
    ['details', 'Profile', 'A'],
    'Review optional profile details',
    'Location requires a deliberate user action',
    async () => {
      await a.goto('/profile/details');
      await a.see('profile-city-input');
      await a.see('profile-details-save');
    }
  );
  await d.step(
    ['discoverability', 'Profile', 'A'],
    'Review social visibility',
    'Privacy and search visibility are distinct settings',
    async () => {
      await a.goto('/profile/social-privacy');
      await a.see('privacy-private-account');
      await a.see('privacy-discoverable-search');
    }
  );
  await d.step(
    ['data', 'Profile', 'A'],
    'Inspect personal data options',
    'Profile offers separate destinations and starts neither operation',
    async () => {
      await a.hit('profile-privacy');
      await a.see('privacy-open-export');
      await a.see('privacy-open-delete');
      await a.absent('privacy-export-request');
      await a.absent('privacy-delete-review');
    }
  );
  await accountPrivacyChoices(d);
}

decisions.push({
  spec: journey({
    id: 'returning',
    title: 'Return with another sign-in method',
    description:
      'Alice saves her profile with Google, signs out and returns through Apple using the same verified test address.',
    roles: ['Returning member'],
    features: ['auth', 'account'],
    routes: [
      '/more/account',
      '/profile',
      '/profile/edit',
      '/profile/handle',
      '/sso-callback',
    ],
    states: [
      'signed in',
      'signed out',
      'account match',
      'linked methods',
      'profile editor',
    ],
    sources: [
      'auth/matching-accounts',
      'profile/apple-sign-in',
      'profile/sign-in-methods',
      'profile/profile-edit',
    ],
  }),
  async perform(d) {
    await accounts(d);
    const a = d.actor('A');
    await d.step(
      ['logout', 'Account', 'A'],
      'Sign out of the Google session',
      'The sign-in choices become available again',
      async () => {
        await signOut(a.ui);
        await a.see(H.accountSignIn);
        await a.absent(H.accountSignOut);
      }
    );
    await d.step(
      ['apple', 'Account', 'A'],
      'Choose the same email through Apple',
      'The Apple identity provider asks for permission',
      async () => {
        await a.hit(
          H.accountSignIn,
          H.authMethodApple,
          'oauth-mock-account-' + harnessIdpAccountId(a.email)
        );
        await a.see('oauth-mock-allow');
      }
    );
    await d.step(
      ['methods', 'Account', 'A'],
      'Allow Apple access',
      'Both sign-in methods appear on one account',
      async () => {
        await grantAccess(a, d.stack.web);
        await a.see(H.accountSignInMethod('google'), a.email);
        await a.see(H.accountSignInMethod('apple'), a.email);
      }
    );
    await d.step(
      ['editor', 'Profile', 'A'],
      'Confirm the existing profile',
      'The original handle is still present and can be edited',
      async () => {
        await openTab(a.ui, H.tabProfile);
        await a.see(H.profileDisplayUsername, a.handle);
        await a.hit(H.profileEdit);
        await a.see(H.profileEditUsername);
        await a.see(H.profileEditAvatar);
      }
    );
  },
});
