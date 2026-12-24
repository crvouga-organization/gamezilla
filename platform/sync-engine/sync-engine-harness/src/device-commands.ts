import { defineAction } from '@platform/test-runtime-shared/define-action';
import { isDbOpen } from './invariants';
import { SPACE_MEMBERSHIP_SESSION } from './membership-query';
import { colourNote, tagNote } from './note-details';
import { forgetOwedRestart } from './pool-support';
import { addClient as add, nudge, unsubscribe } from './regression-actions';
import type { SyncWorld } from './sync-writes';
import { waitUntil } from './wait-until';

type Device = {
  readonly id: string;
  readonly actorId: string;
  readonly inSpaces?: boolean;
};

const addClient = defineAction<SyncWorld, [Device]>({
  name: 'addClient',
  pool: false,
  act: (world, { id, actorId, inSpaces }) => {
    if (world.runtime.kernel.metas.has(id)) return;
    return add.act(world, {
      id,
      actorId,
      ...(inSpaces === true ? { sessionQuery: SPACE_MEMBERSHIP_SESSION } : {}),
    });
  },
});

const reopen = defineAction<SyncWorld, [string]>({
  name: 'reopen',
  pool: false,
  act: async (world, id) => {
    if (!world.runtime.kernel.metas.has(id)) return;
    await world.node(id).restart({ preserveLocalDb: true });
    forgetOwedRestart(world, id);
  },
});

const signBackIn = defineAction<SyncWorld, [string]>({
  name: 'signBackIn',
  pool: false,
  act: async (world, id) => {
    const client = world.clients.get(id);
    if (client === undefined || !world.runtime.owed.fresh.has(id)) return;
    world.net(id, 'sync').set('ok');
    await client.connect();
    client.online(true);
    await waitUntil(
      {
        seed: world.seed,
        scheduler: world.runtime.kit.scheduler,
        network: world.session.network,
      },
      async () => !(await isDbOpen(client.db)),
      { withinMs: 5000, stepMs: 50 }
    );
    return reopen.act(world, id);
  },
});

export const deviceCommands = {
  addClient,
  reopen,
  signBackIn,
  nudge,
  unsubscribe,
  colourNote,
  tagNote,
};
