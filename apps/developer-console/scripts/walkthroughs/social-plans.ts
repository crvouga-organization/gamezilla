import { expect } from '@playwright/test';
import {
  openTab,
  stopActiveSpace,
} from '@product/app-shell-harness/journey-gestures';
import {
  journey,
  socialRoutes,
  spaceRoutes,
} from '@product/experience-harness/catalog';
import type { Scenario } from '@product/experience-harness/contracts';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import { openMode } from './actions/mode';
import {
  accounts,
  friends,
  privacy,
  readNotice,
  visitFriend,
} from './actions/people';
import { host } from './actions/play';
import { seeSpaceEnd } from './space-end';

async function recentActivity(d: Director) {
  const alice = d.actor('A');
  const basil = d.actor('B');
  await d.step(
    ['lesson', 'Quoridor', 'A'],
    'Complete the first lesson and stop hosting',
    'Alice finishes the lesson and closes her space',
    async () => {
      await host(alice);
      await openMode(alice, 'classroom', 'quoridor');
      await alice.see('practice-lesson-1', 'Advance your pawn');
      const move = alice.loc('practice-board-action-e2');
      await expect(async () => {
        if (await alice.loc('practice-lesson-1').isVisible())
          await alice.hit('practice-lesson-1');
        await expect(move).toBeVisible({ timeout: 1500 });
      }).toPass({ timeout: 15000 });
      await move.press('Enter');
      await alice.see('practice-next', 'Next lesson');
      await alice.hit('practice-syllabus');
      await alice.see('practice-progress-count', '1 of');
      await stopActiveSpace(alice.ui);
      await alice.see(H.spaceStopped);
    }
  );
  await d.step(
    ['activity', 'Friends', 'B'],
    'Find Alice in Friends',
    'Basil sees the completed Quoridor lesson and can invite Alice',
    async () => {
      await openTab(basil.ui, H.tabProfile);
      await basil.hit(H.profileFriendsStats);
      await basil.see(H.friendsListRow(alice.handle));
      await basil.see('friends-group-recent');
      await basil.verify('Lesson and invitation', async () => {
        await expect(
          basil.page.getByText(/Quoridor lesson completed/)
        ).toBeVisible();
        await expect(
          basil.page.getByRole('button', { name: 'Play with @' + alice.handle })
        ).toBeVisible();
        return 'Play is available next to the completed lesson';
      });
    }
  );
  await d.step(
    ['invite', 'Friends', 'B'],
    'Ask Alice to play from her row',
    'Basil opens his own space in one press',
    async () => {
      await basil.page
        .getByRole('button', { name: 'Play with @' + alice.handle })
        .click();
      await seeSpaceEnd(basil, 'stop');
    }
  );
}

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
export const socialPlans: readonly Plan[] = [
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
      id: 'friend-activity',
      title: 'Invite a friend after a lesson',
      description:
        'Alice learns Quoridor. Basil finds her lesson in Friends and invites her to play.',
      features: ['auth', 'social', 'spaces', 'quoridor'],
      routes: [...socialRoutes, ...spaceRoutes],
      states: ['friends', 'lesson', 'recent activity', 'invitation'],
      sources: ['friends/friend-activity'],
    },
    recentActivity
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
];
