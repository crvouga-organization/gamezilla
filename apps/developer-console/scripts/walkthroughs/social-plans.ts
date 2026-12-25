import {
  journey,
  socialRoutes,
  spaceRoutes,
} from '@product/experience-harness/catalog';
import type { Scenario } from '@product/experience-harness/contracts';
import type { Director, Plan } from '@product/walkthrough-harness/director';
import {
  accounts,
  friends,
  privacy,
  readNotice,
  visitFriend,
} from './actions/people';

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
