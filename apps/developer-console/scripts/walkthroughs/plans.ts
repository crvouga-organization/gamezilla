import { expect } from '@playwright/test';
import { appBooted } from '@product/app-shell-harness/anonymous-gestures';
import {
  PLAY_E4,
  PLAY_E5,
} from '@product/app-shell-harness/multiplayer-journey';
import {
  abortSpec,
  flagship,
  journey,
  sharedPool,
  spaceRoutes,
} from '@product/experience-harness/catalog';
import {
  profileMatches,
  recoverySpec,
  timeoutSpec,
} from '@product/experience-harness/chess';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import { access } from './actions/access';
import { arcade } from './actions/arcade';
import { noMatchMove, seeMatchMove } from './actions/board-moves';
import { chess960 } from './actions/chess960';
import { content } from './actions/content';
import { continuity } from './actions/continuity';
import { decisions } from './actions/decisions';
import { games } from './actions/games';
import { languagePlan } from './actions/language';
import { local } from './actions/local';
import { matches } from './actions/matches';
import { matchmaking } from './actions/matchmaking';
import { accounts, authenticate, friends, identities } from './actions/people';
import {
  formMatch,
  join,
  pair,
  play,
  presence,
  profileResults,
  queue,
  sharedSearch,
} from './actions/play';
import { preferences } from './actions/preferences';
import { sessions } from './actions/sessions';
import { hosting, mobilePlans, variants } from './actions/variants';
import { expansion } from './expansion';
import { checkLobbyNavigation } from './openings';
import { socialPlans } from './social-plans';
import { tournament } from './tournament';
import { watchers } from './watchers';
export const plans: Plan[] = [
  {
    spec: flagship,
    async perform(d) {
      await accounts(d);
      await friends(d);
      await play(d);
    },
  },
  { spec: sharedPool, perform: resumeSearch },
  tournament,
  watchers,
  ...variants,
  ...games,
  ...local,
  ...sessions,
  chess960,
  ...access,
  ...preferences,
  languagePlan,
  ...arcade,
  ...content,
  ...continuity,
  ...matches,
  ...matchmaking,
  ...decisions,
  ...expansion,
];
plans.push(
  ...socialPlans,
  {
    spec: journey({
      id: 'manage',
      title: 'Manage a shared space',
      description:
        'Rename a space, check the guest restrictions, then remove and readmit a visitor.',
      features: ['spaces', 'presence'],
      roles: ['Moderator', 'Guest'],
      routes: spaceRoutes,
      states: [
        'settings',
        'rename',
        'restricted',
        'confirmation',
        'removed',
        'rejoined',
      ],
      sources: [
        'spaces/space-rename',
        'spaces/space-remove-person',
        'spaces/space-guest-host',
      ],
    }),
    perform: manage,
  },
  {
    spec: abortSpec,
    perform: abort,
  }
);
async function resumeSearch(d: Director) {
  await authenticate(d, false, true);
  await sharedSearch(d);
}
async function manage(d: Director) {
  await hosting(d, 'A');
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['visit', 'People', 'B'],
    'Join the host',
    'A guest can view members but cannot remove the host',
    async () => {
      await join(b, a);
      await presence(b, 2);
      await b.verify('No controls for removing members', async () => {
        await expect(
          b.page.locator('[data-testid^=space-remove-person-]:visible')
        ).toHaveCount(0);
        return 'No remove controls';
      });
    }
  );
  await d.step(
    ['rename', 'Settings', 'A'],
    'Open the name editor',
    'Only Alice can edit the space name',
    async () => {
      await a.hit(H.spaceSettings, H.spaceRename);
      await a.see(H.spaceRenameInput);
      await b.absent(H.spaceRenameInput);
    }
  );
  await d.step(
    ['renamed', 'Settings', 'A'],
    'Save a new name',
    'The saved name is visible in space settings',
    async () => {
      await a.ui.get(H.spaceRenameInput).input('Friday games');
      await a.hit(H.spaceRenameConfirm, H.spaceMutationDismiss);
      await a.see(H.spaceSettingsName, 'Friday games');
    }
  );
  await removeGuest(d);
}
async function removeGuest(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B');
  await b.hit(H.spaceMembersClose);
  await d.step(
    ['remove', 'People', 'A'],
    'Select the sole guest for removal',
    'Only the guest can be removed, with confirmation',
    async () => {
      await a.hit(H.spaceManagementTabs + '-people');
      const remove = a.page.locator(
        '[data-testid^=space-remove-person-]:visible'
      );
      await expect(remove).toHaveCount(1);
      await remove.click();
      await a.see(H.spaceRemoveConfirm);
    }
  );
  await d.step(
    ['removed', 'People', 'A'],
    'Remove Basil',
    'Alice keeps hosting while Basil loses subscription',
    async () => {
      await a.hit(H.spaceRemoveConfirm);
      await a.see(H.spaceRemoveSuccess);
      await b.absent(H.spaceLeave);
      await a.hit(H.spaceMutationDismiss);
      await b.see(H.spaceJoin);
      await a.verify('Only the host remains in People', async () => {
        const rows = a.page.locator('[data-testid^=space-member-row-]:visible');
        await expect(rows).toHaveCount(1);
        await expect(rows).toContainText('Host');
        return await rows.innerText();
      });
    }
  );
  await d.step(
    ['rejoin', 'People', 'B'],
    'Return using the public link',
    'The host can admit the same visitor again',
    async () => {
      await a.hit(H.spaceMembersClose);
      await join(b, a);
      await presence(a, 2);
    }
  );
}
async function abort(d: Director, prepare?: typeof accounts) {
  await hosting(d, d.all, prepare);
  await queue(d, 'AB');
  await formMatch(d, 'B');
  const b = d.actor('B');
  await d.step(
    ['abort', 'Blitz', 'B'],
    'Request to abort',
    'The dialog allows cancellation before the first move',
    async () => {
      if (await b.loc('multiplayer-open-commands').isVisible())
        await b.hit('multiplayer-open-commands');
      await b.hit('multiplayer-abort');
      await b.see('multiplayer-confirm');
      await b.see('multiplayer-cancel');
    }
  );
  await d.step(
    ['aborted', 'Blitz', 'B'],
    'Abort the unplayed game',
    'Both boards report an aborted game with no winner',
    async () => {
      await b.hit('multiplayer-confirm', 'multiplayer-dismiss');
      await d.together('AB', (p) =>
        p.verify('Aborted without result', async () => {
          await expect(p.loc('multiplayer-game')).toHaveAttribute(
            'data-outcome',
            'aborted',
            { timeout: 15000 }
          );
          return 'Aborted';
        })
      );
    }
  );
}
plans.push(
  {
    spec: recoverySpec,
    async perform(d) {
      await hosting(d);
      await queue(d, 'AB');
      const { white, black } = await formMatch(d, 'B');
      await d.step(
        ['open-file', 'Blitz', white.id],
        'White plays e4',
        'Both players see the first move',
        async () => {
          await PLAY_E4(white.ui);
          await d.together('AB', (p) => seeMatchMove(p, 1, 'e4'));
        }
      );
      await d.step(
        ['offline', 'Connection', white.id],
        'Take White offline',
        'White keeps the last known move and Black remains online',
        async () => {
          await white.page.context().setOffline(true);
          await white.see(H.statusConnectionMissing);
          await seeMatchMove(white, 1, 'e4');
          await black.absent(H.statusConnectionMissing);
        }
      );
      await d.step(
        ['reply', 'Blitz', black.id],
        'Black replies with e5',
        'Only the online player sees the new move',
        async () => {
          await PLAY_E5(black.ui);
          await seeMatchMove(black, 2, 'e5');
          await noMatchMove(white, 2);
        }
      );
      await d.step(
        ['online', 'Connection', white.id],
        'Reconnect White',
        'Both boards include e5 and White can move again',
        async () => {
          await white.page.context().setOffline(false);
          await white.absent(H.statusConnectionMissing);
          await d.together('AB', (p) => seeMatchMove(p, 2, 'e5'));
          await white.verify('White to move', async () => {
            await expect(white.loc('multiplayer-game')).toHaveAttribute(
              'data-can-move',
              'true'
            );
            return 'White can move';
          });
        }
      );
    },
  },
  {
    spec: timeoutSpec,
    async perform(d) {
      await hosting(d);
      await queue(d, 'AB');
      await formMatch(d, 'B');
      await d.step(
        ['timeout', 'First move', d.all],
        'Wait through the opening countdown',
        'The match aborts for both players after 30 seconds without a move',
        async () => {
          await d.together(d.all, (p) =>
            p.verify('Match aborted on the opening deadline', async () => {
              await expect(p.loc('multiplayer-game')).toHaveAttribute(
                'data-outcome',
                'aborted',
                { timeout: 48000 }
              );
              return 'Aborted';
            })
          );
        }
      );
    },
  },
  {
    spec: journey({
      id: 'loading',
      title: 'A slow first launch',
      description:
        'Delay application scripts to inspect the opening document. Resume the load to reach the interactive guest lobby.',
      features: ['auth', 'navigation'],
      roles: ['First-time guest'],
      routes: ['/', '/search'],
      states: ['loading', 'ready', 'guest search'],
      sources: ['journeys/first-opening', 'app-shell/app-shell'],
    }),
    async perform(d) {
      const a = d.actor('A');
      const release = Promise.withResolvers<void>();
      const api = /\.js(?:\?.*)?$/;
      await a.page.route(api, async (route) => {
        await release.promise;
        await route.continue();
      });
      try {
        await d.step(
          ['loading', 'Opening', 'A'],
          'Open the app on a slow connection',
          'The browser shows its opening document before scripts finish loading',
          async () => {
            await a.page.goto(d.stack.web, { waitUntil: 'commit' });
            await a.verify('Opening document', async () => {
              const opening = a.page
                .locator(
                  '[data-startup-shell]:visible, [data-testid=space-start]:visible'
                )
                .first();
              await expect(opening).toBeVisible();
              return (
                (await opening.getAttribute('aria-label')) ??
                (await opening.innerText())
              );
            });
          }
        );
      } finally {
        release.resolve();
      }
      await d.step(
        ['ready', 'Opening', 'A'],
        'Resume the connection',
        'The real guest lobby replaces the loading screen',
        async () => {
          await a.page.waitForLoadState('load');
          await appBooted(a.ui);
          await a.see(H.spaceStart);
          await a.absent(H.bootLoading);
        }
      );
      await checkLobbyNavigation(d);
    },
  }
);

plans.push(
  {
    spec: journey({
      id: 'apple',
      title: 'Sign in with Apple',
      description:
        'Sign in with the local Apple provider. Open an export link belonging to a different account and verify that access is denied.',
      features: ['auth', 'account'],
      roles: ['Account owner'],
      routes: [
        '/more/account',
        '/sso-callback',
        '/profile/privacy/export/:accountId',
      ],
      states: ['consent', 'signed in', 'restricted'],
      sources: [
        'profile/apple-sign-in',
        'auth/at-google-and-apple',
        'profile/personal-data-export',
      ],
    }),
    async perform(d) {
      await authenticate(d, true);
      await d.step(
        ['restricted', 'Privacy', 'A'],
        'Open an export link for a different account',
        'The app refuses access and offers no download',
        async () => {
          const p = d.actor('A');
          await p.goto(
            '/profile/privacy/export/00000000-0000-4000-8000-000000000001'
          );
          await p.verify('No access to the other account', async () => {
            const denial = p.page.getByText(
              'This export belongs to another account and cannot be downloaded.',
              { exact: true }
            );
            await expect(denial).toBeVisible({ timeout: 15000 });
            await expect(
              p.page.getByRole('button', { name: /^Download/ })
            ).toHaveCount(0);
            await expect(p.loc('privacy-export-summary')).toHaveCount(0);
            await expect(p.loc('privacy-export-detail')).toHaveCount(0);
            await expect(p.loc('privacy-export-request')).toHaveCount(0);
            await expect(p.loc('privacy-deletion-task')).toHaveCount(0);
            await expect(p.loc('privacy-consequences')).toHaveCount(0);
            return denial.innerText();
          });
        }
      );
    },
  },
  ...identities
);
for (const spec of profileMatches)
  plans.push({
    spec,
    async perform(d) {
      if (spec.id === 'void-result') {
        await abort(d, accounts);
        await profileResults(d, 'aborted');
      } else {
        await hosting(d, d.all, accounts);
        await queue(d, d.all, '5+0', 'rated');
        await pair(d, 'B');
        await profileResults(d, 'resigned');
      }
    },
  });

plans.push(...mobilePlans(plans));
