import { syncCommands } from '@platform/sync-engine-harness/device-actions';
import {
  createSpace,
  endSpace,
  joinSpace,
  leaveSpace,
} from '@platform/sync-engine-harness/membership-mutations';
import { notesDeniedQuery } from '@platform/sync-engine-harness/queries';
import { hasTopic, lacksTopic } from '@platform/sync-engine-harness/reads';
import { subscribedTopics } from '@platform/sync-engine-harness/sync-observations';
import { roomTopic } from '@platform/sync-engine-harness/topics';
import { SETTLE_MS } from './note-writes';
import type { SyncWorld } from './world';
import { app, ensureDevice, Given, When } from './world';

async function subscribed(
  w: SyncWorld,
  actor: string,
  space: string,
  inside: boolean
) {
  await w.s.until((s) => subscribedTopics(s, actor), {
    maxMs: SETTLE_MS,
    pred: inside ? hasTopic(roomTopic(space)) : lacksTopic(roomTopic(space)),
  });
}

async function join(w: SyncWorld, actor: string, space: string) {
  const id = await ensureDevice(w, app(actor), true);
  await w.s.apply(syncCommands.domain, {
    clientId: id,
    mutation: joinSpace.name,
    args: { spaceId: space },
  });
  w.spaceOf.set(actor, space);
}

async function leave(w: SyncWorld, actor: string, space: string) {
  const id = await ensureDevice(w, app(actor), true);
  await w.s.apply(syncCommands.domain, {
    clientId: id,
    mutation: leaveSpace.name,
    args: { spaceId: space },
  });
  w.spaceOf.delete(actor);
}

Given(
  '{actor} and {actor} are in the shared space {string}',
  async (w, host: string, guest: string, space: string) => {
    const hostId = await ensureDevice(w, app(host), true);
    await ensureDevice(w, app(guest), true);
    await w.s.apply(syncCommands.domain, {
      clientId: hostId,
      mutation: createSpace.name,
      args: { id: space, title: space },
    });
    w.spaceOf.set(host, space);
    w.hostOf.set(space, host);
    await subscribed(w, host, space, true);
    await join(w, guest, space);
    await subscribed(w, guest, space, true);
  }
);

Given(
  '{actor} has left the shared space {string}',
  async (w, actor: string, space: string) => {
    await leave(w, actor, space);
    await subscribed(w, actor, space, false);
  }
);

When(
  '{actor} joins the shared space {string}',
  (w, actor: string, space: string) => join(w, actor, space)
);

When(
  '{actor} leaves the shared space {string}',
  (w, actor: string, space: string) => leave(w, actor, space)
);

Given('the shared space {string} has ended', async (w, space: string) => {
  const host = w.hostOf.get(space);
  if (host === undefined) throw new Error(`nobody started "${space}"`);
  await w.s.apply(syncCommands.domain, {
    clientId: host,
    mutation: endSpace.name,
    args: { spaceId: space },
  });
});

async function openNotIn(w: SyncWorld, actor: string): Promise<void> {
  const id = await ensureDevice(w, app(actor), true);
  await w.s.apply(syncCommands.subscribe, id, notesDeniedQuery.name);
}

When(
  '{actor} opens the shared space "Work", which they are not in',
  (w, actor: string) => openNotIn(w, actor)
);

Given(
  '{actor} has opened the shared space "Work", which they are not in',
  (w, actor: string) => openNotIn(w, actor)
);

When(
  '{actor} closes the shared space "Work" and their app catches up',
  async (w, actor: string) => {
    const id = await ensureDevice(w, app(actor), true);
    await w.s.apply(syncCommands.unsubscribe, id, notesDeniedQuery.name);
    await w.s.apply(syncCommands.nudge, id);
  }
);
