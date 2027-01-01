import { expect } from '@playwright/test';
import {
  openTab,
  stopActiveSpace,
} from '@product/app-shell-harness/journey-gestures';
import { spaceLinkFromLocation } from '@product/app-shell-harness/journey-types';
import { joinFromLink } from '@product/app-shell-harness/space-gestures';
import {
  journey,
  socialRoutes,
  spaceRoutes,
} from '@product/experience-harness/catalog';
import { Handles as H } from '@product/test-ids-shared/handles';
import type {
  Director,
  Plan,
  Player,
} from '@product/walkthrough-harness/director';
import { accounts, authenticate, open } from './people';
import { host, join, presence } from './play';
import { hosting } from './variants';

async function add(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B');
  await accounts(d);
  await d.step(
    ['host', 'Space', 'AB'],
    'Start hosting while Basil looks at Spaces',
    'Basil has no invitation yet',
    async () => {
      await Promise.all([host(a), openTab(b.ui, H.tabSpaces)]);
      await b.see(H.spaceStart);
      await b.absent(H.spaceCard(a.handle));
    }
  );
  await d.step(
    ['find', 'People', 'A'],
    'Look for Basil using his handle',
    'Alice can add the intended account from the member list',
    async () => {
      await a.hit(
        H.spaceMembersButton,
        H.spaceInviteFriends,
        H.spaceAddTrigger
      );
      await a.ui.get(H.spaceAddQuery).input(b.handle);
      await a.verify('Only Basil matches the search', async () => {
        const row = a.page.locator('[data-testid^=space-add-person-]:visible');
        await expect(row).toHaveCount(1, { timeout: 12000 });
        await expect(row).toContainText(b.handle);
        return row.innerText();
      });
    }
  );
  await d.step(
    ['add', 'People', 'A'],
    'Give Basil lobby access',
    'The lobby updates while Basil remains outside the space',
    async () => {
      await a.page.locator('[data-testid^=space-add-person-]:visible').click();
      await a.see(H.spaceAddSuccess);
      await a.hit(H.spaceShareClose);
      await b.see(H.spaceCard(a.handle));
      await b.absent(H.spaceLeave);
      await a.verify('Active participants: 1', async () => {
        await expect(a.loc(H.spacePresenceCount)).toHaveText('1');
        return '1';
      });
    }
  );
  await lobby(d);
}
async function lobby(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['lobby', 'Space', 'B'],
    'Reopen the lobby and select Alice’s space',
    'Access persists without automatically joining',
    async () => {
      await b.page.reload();
      await b.hit(H.spaceCard(a.handle));
      await b.see(H.spaceJoin);
      await b.absent(H.spaceLeave);
    }
  );
  await d.step(
    ['accept', 'Space', 'B'],
    'Join from the lobby',
    'Both people are present and Basil cannot add anyone else',
    async () => {
      await joinFromLink(b.ui);
      await b.see(H.spaceLeave);
      await presence(b, 2);
      await b.hit(H.spaceInviteFriends);
      await b.see(H.spaceCopyLink);
      await b.absent(H.spaceAddTrigger);
      await b.hit(H.spaceShareClose);
      await a.verify('Active participants: 2', async () => {
        await expect(a.loc(H.spacePresenceCount)).toHaveText('2');
        return '2';
      });
    }
  );
}
async function link(d: Director) {
  await hosting(d, 'A');
  const a = d.actor('A'),
    b = d.actor('B'),
    url = spaceLinkFromLocation(await a.takeAddress());
  await d.step(
    ['preview', 'Link', 'B'],
    'Open a public space link twice',
    'Both visits offer joining. Neither visit grants subscription.',
    async () => {
      await b.goto(url);
      await b.see(H.spaceJoin);
      await b.page.reload();
      await b.see(H.spaceJoin);
      await b.absent(H.spaceLeave);
    }
  );
  await d.step(
    ['close', 'Link', 'A'],
    'Stop hosting while the invitation is open',
    'The preview no longer offers a seat',
    async () => {
      await stopActiveSpace(a.ui);
      await b.see(H.spaceStopped);
      await b.absent(H.spaceJoin);
    }
  );
  await d.step(
    ['expired', 'Link', 'B'],
    'Open the original link again',
    'The stopped state survives a new visit',
    async () => {
      await b.goto(url);
      await b.see(H.spaceStopped);
      await b.absent(H.spaceJoin);
      await b.hit(H.spaceStoppedBack);
      await b.see(H.spaceStart);
    }
  );
}
async function missing(d: Director) {
  await open(d);
  const a = d.actor('A');
  await d.step(
    ['missing', 'Links', 'A'],
    'Follow a link with a nonexistent space identifier',
    'The missing-space message offers a way back',
    async () => {
      await a.goto('/space/00000000-0000-4000-a000-000000000001');
      await a.see(H.spaceNotFound);
      await a.see(H.spaceNotFoundBack);
      await a.absent(H.spaceJoin);
    }
  );
  await d.step(
    ['back', 'Links', 'A'],
    'Go back to Spaces',
    'The guest can start a new space',
    async () => {
      await a.hit(H.spaceNotFoundBack);
      await a.see(H.spaceStart);
      await a.absent(H.spaceNotFound);
    }
  );
}
async function work(p: Player, mode: 'online' | 'offline') {
  await p.ui.key('commandPalette');
  await p.ui.get(H.commandPaletteInput).input('Work ' + mode);
  await p.see(H.commandPalette, 'Work ' + mode);
  await p.ui.get(H.commandPaletteInput).key('enter');
  await p.absent(H.commandPalette);
}
async function away(d: Director) {
  await hosting(d, 'A');
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['preview', 'Connection', 'B'],
    'Open the link before joining',
    'The host is online and the join action is available',
    async () => {
      await b.goto(spaceLinkFromLocation(await a.takeAddress()));
      await b.see(H.spaceJoin);
      await expect(b.loc(H.spaceJoin)).toBeEnabled();
    }
  );
  await d.step(
    ['lost', 'Connection', 'A'],
    'Choose Work offline on the host device',
    'Basil stays online and sees the offline host warning',
    async () => {
      await work(a, 'offline');
      await a.see(H.statusWorkOffline);
      await a.see(H.statusConnectionMissing);
      await b.absent(H.statusConnectionMissing);
      await b.see(H.spaceJoinHostOfflineTag);
      await b.see(H.spaceHostOffline);
      await b.absent(H.spaceJoin);
    }
  );
  await d.step(
    ['reconnect', 'Connection', 'A'],
    'Reconnect Alice',
    'The invitation becomes usable again',
    async () => {
      await work(a, 'online');
      await a.absent(H.statusWorkOffline);
      await a.absent(H.statusConnectionMissing);
      await b.absent(H.spaceJoinHostOfflineTag);
      await b.see(H.spaceJoin);
      await expect(b.loc(H.spaceJoin)).toBeEnabled();
    }
  );
  await d.step(
    ['join', 'Space', 'B'],
    'Join the recovered host',
    'Both see exactly two people',
    async () => {
      await joinFromLink(b.ui);
      await b.see(H.spaceLeave);
      await d.together(d.all, (p) => presence(p, 2));
    }
  );
}
const switchId = 'space-use-this-device';
async function control(owner: Player, follower: Player) {
  await follower.see(switchId);
  await owner.absent(switchId);
  await owner.see(H.gameMenu('chess'));
}
async function transfer(d: Director) {
  await authenticate(d, false, true);
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['host', 'Space', 'AB'],
    'Create a space and prepare its link on the first device',
    'The second device lists the shared space just once',
    async () => {
      await host(a, 'second-device');
      await openTab(b.ui, H.tabSpaces);
      await b.verify('One shared lobby entry', async () => {
        const card = b.page.locator('[data-testid^=space-lobby-card-]:visible');
        await expect(card).toHaveCount(1, { timeout: 15000 });
        return card.innerText();
      });
    }
  );
  await d.step(
    ['mirror', 'Devices', 'B'],
    'Open the space on a second signed-in device',
    'Alice is offered control on the second device',
    async () => {
      await b.page.locator('[data-testid^=space-lobby-card-]:visible').click();
      await control(a, b);
    }
  );
  await d.step(
    ['switch', 'Devices', 'B'],
    'Take over from the second device',
    'The first device now follows the second',
    async () => {
      await b.hit(switchId);
      await control(b, a);
    }
  );
  await d.step(
    ['restore', 'Devices', 'A'],
    'Switch back to the original controller',
    'Only the second device is offered control',
    async () => {
      await a.hit(switchId);
      await control(a, b);
    }
  );
}
export const access: Plan[] = [
  {
    spec: journey({
      id: 'add-person',
      title: 'Give a visitor lobby access',
      description:
        'Find an account, share a space, and let its recipient choose when to join.',
      roles: ['Host', 'Invitee'],
      routes: [...socialRoutes, ...spaceRoutes],
      features: ['social', 'auth', 'spaces'],
      states: [
        'discovery',
        'added',
        'invited',
        'preview',
        'joined',
        'restricted',
      ],
      sources: [
        'spaces/space-add-person',
        'spaces/space-live-presence',
        'spaces/space-start',
      ],
    }),
    perform: add,
  },
  {
    spec: journey({
      id: 'space-links',
      title: 'From an open link to a closed space',
      description:
        'Compare a repeat visit before and after the host stops sharing.',
      roles: ['Host', 'Visitor'],
      routes: spaceRoutes,
      features: ['spaces', 'navigation'],
      states: ['preview', 'refresh', 'closed', 'lobby'],
      sources: ['spaces/space-links', 'spaces/space-stop'],
    }),
    perform: link,
  },
  {
    spec: journey({
      id: 'missing-space',
      title: 'An unknown space link',
      description:
        'Follow a link to a space that never existed, then recover to the lobby.',
      roles: ['Visitor'],
      routes: spaceRoutes,
      features: ['spaces', 'navigation'],
      states: ['not found', 'recovery'],
      sources: ['spaces/space-links'],
    }),
    perform: missing,
  },
  {
    spec: journey({
      id: 'host-away',
      title: 'The host loses connection',
      description:
        'Watch the join invitation while Alice disconnects and reconnects.',
      roles: ['Host', 'Visitor'],
      routes: spaceRoutes,
      features: ['spaces', 'presence'],
      states: [
        'available',
        'host offline',
        'join unavailable',
        'reconnected',
        'joined',
      ],
      sources: [
        'spaces/space-needs-connection',
        'spaces/space-connection-comes-and-goes',
        'spaces/space-guest-link-join',
      ],
    }),
    perform: away,
  },
  {
    spec: journey({
      id: 'handoff',
      title: 'One host on two devices',
      description:
        'Alice signs in twice and moves control between two separate browsers.',
      roles: ['First device', 'Second device'],
      routes: [...socialRoutes, ...spaceRoutes],
      features: ['spaces', 'auth'],
      states: [
        'same account',
        'controller',
        'mirrored',
        'transferred',
        'restored',
      ],
      sources: [
        'spaces/space-one-person-many-devices',
        'spaces/space-device-control',
      ],
    }),
    perform: transfer,
  },
];

async function leaveOffline(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B');
  await accounts(d);
  await d.step(
    ['enter', 'Subscription', 'AB'],
    'Join a signed-in host',
    'The guest has subscription and can leave',
    async () => {
      await host(a);
      await join(b, a);
    }
  );
  await d.step(
    ['lost', 'Connection', 'A'],
    'Disconnect the host',
    'The guest can still choose to leave',
    async () => {
      await work(a, 'offline');
      await a.see(H.statusWorkOffline);
      await b.see(H.spaceHostOffline);
      await b.see(H.spaceLeave);
      await b.absent(H.statusConnectionMissing);
    }
  );
  await d.step(
    ['leave', 'Subscription', 'B'],
    'Leave while the host is offline',
    'The decision is confirmed locally and subscription ends',
    async () => {
      await b.hit(H.spaceLeave);
      await b.see(H.spaceLeaveConfirm);
      await b.hit(H.spaceLeaveConfirm, H.spaceMutationDismiss);
      await b.absent(H.spaceLeave);
      await b.see(H.spaceJoinHostOfflineTag);
    }
  );
  await d.step(
    ['restore', 'Subscription', 'A'],
    'Bring the host back online',
    'Basil can join again and the host is alone',
    async () => {
      await work(a, 'online');
      await a.absent(H.statusWorkOffline);
      await b.see(H.spaceJoin);
      await b.absent(H.spaceLeave);
      await presence(a, 1);
    }
  );
}
function hostedId(a: Player): string {
  const id = spaceLinkFromLocation(a.page.url()).split('/')[2];
  if (!id) throw Error('Space identifier missing');
  return id;
}

export async function hostTwoSpaces(d: Director, prepare = open) {
  await hosting(d, 'A', prepare);
  const a = d.actor('A');
  const first = hostedId(a);
  await d.step(
    ['lobby', 'Lobby', 'A'],
    'Minimize the hosted space',
    'The active space is still in the lobby',
    async () => {
      await a.hit(H.spaceClose);
      await a.see(H.spaceLobbyCard(first));
      await a.see(H.spaceStart);
    }
  );
  await d.step(
    ['second', 'Hosting', 'A'],
    'Host another space for free',
    'A different space opens with games and host controls',
    async () => {
      await a.hit(H.spaceStart);
      await a.see(H.spaceStop);
      await a.see(H.gameMenu('chess'));
      expect(hostedId(a)).not.toBe(first);
      await a.absent(H.spacesHostingLimit);
      await a.absent(H.billingScreen);
      await a.absent(H.authMethodGoogle);
    }
  );
  const second = hostedId(a);
  await d.step(
    ['both', 'Lobby', 'A'],
    'Return to the lobby',
    'Both spaces remain available without an upgrade prompt',
    async () => {
      await a.hit(H.spaceClose);
      await a.see(H.spaceLobbyCard(first));
      await a.see(H.spaceLobbyCard(second));
      await a.absent(H.spacesHostingLimit);
      await a.absent(H.billingSubscribe);
    }
  );
  return [first, second];
}
access.push({
  spec: journey({
    id: 'leave-away',
    title: 'Leave without the host',
    description:
      'Leave a joined space while the host is offline. Verify subscription from both devices after reconnecting.',
    features: ['spaces', 'presence', 'auth'],
    roles: ['Host', 'Guest'],
    routes: spaceRoutes,
    states: ['member', 'host offline', 'left', 'rejoin available'],
    sources: ['spaces/space-leave-without-host', 'spaces/space-guest-leave'],
  }),
  perform: leaveOffline,
});
