import '@product/account-privacy-harness/privacy.steps';

import '@product/test-world-harness/platform';
import '@product/test-world-harness/sounds.steps';
import '@product/profile-harness/profile.steps';
import '@product/billing-harness/access.steps';

import { useHarnessWorld } from '@product/test-world-harness/spec-world';
import { FRIENDS_SYSTEM } from '../open-friends-harness';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

const exported = new Bun.Glob('../../src/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...exported].sort()) await import(`./${file}`);

useHarnessWorld({
  system: FRIENDS_SYSTEM,
  extend: (w) => ({
    beforeAccountDeletion: async (actor: Actor) => {
      await prepareNamedFriend(w.s, actor);
      await prepareNamedFriend(w.s, 'bob');
      await w.s.apply(prepareOldDevice, actor);
      if (await w.s.read(pendingRequestStored, actor, 'bob'))
        await w.s.apply(keepShownRequest, 'bob', actor);
    },
  }),
});

import { prepareOldDevice } from '@product/friends-harness/deleted-device';
import { keepShownRequest } from '@product/friends-harness/privacy-actions';
import { pendingRequestStored } from '@product/friends-harness/relationship-reads';
import { prepareNamedFriend } from '@product/friends-harness/setup-friend-request';
import type { Actor } from '@product/test-world-harness/parameter-types';
