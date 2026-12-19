import { appBooted } from '@libs/runtime-harness-ts/anonymous-gestures';
import { PLAY_E4, PLAY_E5 } from '@libs/runtime-harness-ts/multiplayer-journey';
import { Handles as H } from '@libs/test-ids-shared-ts/handles';
import {
  flagship,
  journey,
  socialRoutes,
  spaceRoutes,
} from '@pkgs/experience-harness-ts/catalog';
import type { Scenario } from '@pkgs/experience-harness-ts/contracts';
import { expect } from '@playwright/test';
import type { Plan } from './capture';
import { decisions } from './decisions';
import type { Director } from './director';
import { games } from './games';
import {
  accounts,
  authenticate,
  claimHandle,
  friends,
  privacy,
  readNotice,
  visitFriend,
} from './people';
import { colours, formMatch, join, play, presence, queue } from './play';
import { hosting, variants } from './variants';
export const plans: Plan[] = [
  {
    spec: flagship,
    async perform(d) {
      await accounts(d);
      await friends(d);
      await play(d);
    },
  },
];
plans.push(...variants);
plans.push(...games);
plans.push(...decisions);

function social(
  spec: Description,
  actions: (d: Director) => Promise<void>
): Plan {
  return {
    spec: journey({
      features: ['social', 'auth'],
      roles: ['Sender', 'Recipient'],
      routes: [...socialRoutes, '/profile/friends', '/profile/user/:userId'],
      ...spec,
    }),
    async perform(d) {
      await accounts(d);
      await friends(d);
      await actions(d);
    },
  };
}
type Description = Omit<
  Parameters<typeof journey>[0],
  'roles' | 'features' | 'routes'
> &
  Partial<Pick<Scenario, 'features' | 'routes'>>;
plans.push(
  social(
    {
      id: 'inbox',
      title: 'Read and archive',
      description:
        'Follow a friendship receipt from the inbox to a profile and back, then archive it.',
      states: ['accepted', 'opened', 'archived', 'inbox'],
      sources: ['friends/inbox-items', 'friends/friend-request-inbox'],
    },
    readNotice
  ),
  social(
    {
      id: 'live',
      title: 'Join a live friend',
      description:
        'Basil watches Alice go live and joins her space directly from his friends list.',
      features: ['auth', 'social', 'spaces', 'presence'],
      routes: [...socialRoutes, ...spaceRoutes],
      states: ['friends list', 'live', 'join preview', 'together'],
      sources: ['friends/friends-live-space', 'spaces/space-live-presence'],
    },
    visitFriend
  ),
  social(
    {
      id: 'block',
      title: 'Block and unblock',
      description:
        'Review a profile, end contact, and decide to allow new requests again.',
      states: ['friends', 'confirmation', 'blocked', 'unblocked'],
      sources: ['friends/friend-block', 'friends/friend-profile'],
    },
    privacy
  ),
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
    spec: journey({
      id: 'abort',
      title: 'Abort before the first move',
      description:
        'Two independent hosts are paired. Basil calls off the game before play starts.',
      features: ['matchmaking', 'games'],
      roles: ['First host', 'Second host'],
      routes: spaceRoutes,
      states: ['queue', 'matched', 'abort', 'confirmation', 'no result'],
      sources: ['games/matched-game-abort', 'matchmaking/being-matched'],
    }),
    perform: abort,
  }
);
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
    'Alice keeps hosting while Basil loses membership',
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
async function abort(d: Director) {
  await hosting(d);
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
    spec: journey({
      id: 'recovery',
      title: 'Catch up after a lost connection',
      description:
        'White misses Black’s reply while offline. The accepted move must reach both boards on reconnect.',
      features: ['matchmaking', 'games', 'presence'],
      roles: ['Player', 'Opponent'],
      routes: spaceRoutes,
      states: ['matched', 'move', 'offline', 'stale board', 'recovered'],
      sources: [
        'games/matched-game-recovery',
        'games/matched-game-offline',
        'games/matched-game-turns',
      ],
    }),
    async perform(d) {
      await hosting(d);
      await queue(d, 'AB');
      const { white, black } = await colours(d, 'B');
      await d.step(
        ['open-file', 'Blitz', white.id],
        'White plays e4',
        'Both players see the first move',
        async () => {
          await PLAY_E4(white.ui);
          await d.together('AB', (p) => p.see('multiplayer-move-1', 'e4'));
        }
      );
      await d.step(
        ['offline', 'Connection', white.id],
        'Take White offline',
        'White keeps the last known move and Black remains online',
        async () => {
          await white.page.context().setOffline(true);
          await white.see(H.statusConnectionMissing);
          await white.see('multiplayer-move-1', 'e4');
          await black.absent(H.statusConnectionMissing);
        }
      );
      await d.step(
        ['reply', 'Blitz', black.id],
        'Black replies with e5',
        'Only the online player sees the new move',
        async () => {
          await PLAY_E5(black.ui);
          await black.see('multiplayer-move-2', 'e5');
          await white.absent('multiplayer-move-2');
        }
      );
      await d.step(
        ['online', 'Connection', white.id],
        'Reconnect White',
        'Both boards include e5 and White can move again',
        async () => {
          await white.page.context().setOffline(false);
          await white.absent(H.statusConnectionMissing);
          await d.together('AB', (p) => p.see('multiplayer-move-2', 'e5'));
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
    spec: journey({
      id: 'timeout',
      title: 'Miss the opening deadline',
      description:
        'A blitz match starts and neither player moves before the first-move deadline.',
      features: ['matchmaking', 'games'],
      roles: ['Player', 'Opponent'],
      routes: spaceRoutes,
      states: ['matched', 'countdown', 'aborted'],
      sources: ['games/matched-game-abort', 'games/matched-game-clock'],
    }),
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
      routes: ['/'],
      states: ['loading', 'ready'],
      sources: ['journeys/first-opening', 'runtime/app-shell'],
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
            return denial.innerText();
          });
        }
      );
    },
  },
  {
    spec: journey({
      id: 'handles',
      title: 'Two people, one handle',
      description:
        'Two guests race to save the same name, then resolve the conflict together.',
      features: ['social', 'account'],
      roles: ['Guest', 'Competing guest'],
      routes: ['/profile', '/profile/edit', '/profile/handle'],
      states: ['draft', 'simultaneous save', 'conflict', 'refused', 'saved'],
      sources: ['profile/username-rules'],
    }),
    perform: claimHandle,
  }
);
