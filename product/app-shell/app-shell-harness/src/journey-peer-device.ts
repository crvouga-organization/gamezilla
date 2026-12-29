import { confirmSignedIn } from '@product/app-shell-harness/journey-gestures';
import type {
  JourneyHost,
  JourneyPeerDevice,
} from '@product/app-shell-harness/journey-types';
import { spaceLinkFromLocation } from '@product/app-shell-harness/journey-types';
import { takeSpaceLink } from '@product/spaces-harness/take-space-link';
import {
  closeApp,
  partition,
  restartApp,
  restoreActorConnection,
} from '@product/test-world-harness/actions';
import { signInWithGoogleAsAccount } from '@product/test-world-harness/auth-actions';
import { accountIdOf } from '@product/test-world-harness/identity';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

export function harnessJourneyPeerDevice(
  w: Pick<HarnessWorld, 's'>,
  peer: {
    current: () => string;
    select: (id: string) => void;
    account: string;
    act: JourneyHost['actAsGuest'];
  }
): JourneyPeerDevice {
  let deviceNumber = 1;
  return {
    spaceLink: () =>
      w.s.read(async (s) => {
        const actor = s.actors.get(peer.current());
        if (actor === undefined)
          throw new Error('The second person has not opened the app');
        return takeSpaceLink(
          s,
          actor.id,
          spaceLinkFromLocation(await actor.currentPath())
        );
      }),
    reopen: () => w.s.apply(restartApp, peer.current()),
    offline: async () => {
      await w.s.apply(partition, peer.current());
      await w.s.advanceTime(1000);
    },
    online: async () => {
      await w.s.apply(restoreActorConnection, peer.current());
      await w.s.advanceTime(100);
    },
    anotherSignedInDevice: async (previousApp) => {
      if ((await w.s.read(accountIdOf, peer.account)) === null)
        throw new Error(
          'The second person must sign in before opening another device'
        );
      if (previousApp === 'close') await w.s.apply(closeApp, peer.current());
      const id = `${peer.account}-device-${++deviceNumber}`;
      await w.s.apply(signInWithGoogleAsAccount, id, peer.account);
      peer.select(id);
      await peer.act('confirmSameAccountOnAnotherDevice', confirmSignedIn);
    },
  };
}
