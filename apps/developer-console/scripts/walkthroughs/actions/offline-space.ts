import { expect } from '@playwright/test';
import { openTab } from '@product/app-shell-harness/journey-gestures';
import { spaceLinkFromLocation } from '@product/app-shell-harness/journey-types';
import { Handles as H } from '@product/test-ids-shared/handles';
import type { Director } from '@product/walkthrough-harness/director';
import { authenticate } from './people';
import { host, presence } from './play';

async function compareLobbies(d: Director) {
  await d.step(
    ['lobby', 'Devices', 'AB'],
    'Compare two empty lobbies',
    'Both devices are signed in without a hosted space',
    () =>
      d.together('AB', async (p) => {
        await openTab(p.ui, H.tabSpaces);
        await p.see(H.spaceStart);
        await expect(
          p.page.locator('[data-testid^=space-lobby-card-]:visible')
        ).toHaveCount(0);
      })
  );
}
async function hostOffline(d: Director) {
  const a = d.actor('A'),
    b = d.actor('B');
  await compareLobbies(d);
  await d.step(
    ['lost', 'Connection', 'A'],
    'Disconnect only the first device',
    'The second device stays online',
    async () => {
      await a.page.context().setOffline(true);
      await a.see(H.statusConnectionMissing);
      await b.absent(H.statusConnectionMissing);
    }
  );
  await d.step(
    ['host', 'Devices', 'A'],
    'Start a space offline',
    'Only the disconnected device has the new space',
    async () => {
      await host(a);
      await b.see(H.spaceStart);
      await expect(
        b.page.locator('[data-testid^=space-lobby-card-]:visible')
      ).toHaveCount(0);
    }
  );
  const id = spaceLinkFromLocation(a.page.url()).split('/')[2];
  if (!id) throw Error('The offline space has no address');
  return H.spaceLobbyCard(id);
}

export async function offlineSpace(d: Director) {
  await authenticate(d, false, true);
  const card = await hostOffline(d);
  const a = d.actor('A'),
    b = d.actor('B');
  await d.step(
    ['prepare', 'Devices', 'A'],
    'Prepare the space link while offline',
    'The space stays off the second device until the host reconnects',
    async () => {
      await a.hit(H.spaceMembersButton, H.spaceInviteFriends);
      await a.see(H.spaceCopyLink, 'Prepare link');
      await a.hit(H.spaceCopyLink);
      await a.hit(H.spaceShareClose, H.spaceMembersClose);
      await a.see(H.statusConnectionMissing);
      await b.absent(card);
    }
  );
  await d.step(
    ['online', 'Connection', 'A'],
    'Restore the hosting connection',
    'The same space appears in the other lobby',
    async () => {
      await a.page.context().setOffline(false);
      await a.absent(H.statusConnectionMissing);
      await b.see(card);
    }
  );
  await d.step(
    ['people', 'Presence', 'B'],
    'Open People on the second device',
    'The mirror sees a single account and may request control',
    async () => {
      await b.hit(card);
      await b.see('space-use-this-device');
      await presence(b, 1);
    }
  );
}
