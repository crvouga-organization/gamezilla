import { expect, test } from 'bun:test';
import { actorEntry, installActorHost } from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import decodeEntry from '@platform/sync-engine-wire-client/sync-decode.actor';
import {
  processWire,
  syncWire,
} from '@platform/sync-engine-wire-client/sync-wire';
import {
  decodeSync,
  queryChunks,
} from '@platform/sync-engine-wire-client/sync-wire-client';

test('query response decode finishes while the wire planner is still busy', async () => {
  const gate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const servers: ReturnType<typeof localPorts>[1][] = [];
  const uninstall = installActorHost((name) => {
    if (name !== 'sync-wire' && name !== 'sync-decode') return null;
    const [client, server] = localPorts();
    servers.push(server);
    if (name === 'sync-decode') {
      decodeEntry(server);
      return client;
    }
    actorEntry({
      ...syncWire,
      create: () => async (task) => {
        if (task.kind === 'queries') {
          started.resolve();
          await gate.promise;
        }
        return processWire(task, true);
      },
    })(server);
    return client;
  });
  try {
    const planning = queryChunks([{ name: 'notes', params: { text: 'held' } }]);
    await started.promise;

    let decodedFirst = false;
    const decoded = decodeSync(
      Response.json({ responses: [{ status: 'not_modified' }] }),
      1
    ).then((value) => {
      decodedFirst = true;
      return value;
    });
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
    expect(decodedFirst).toBe(true);
    expect(await decoded).toEqual({ responses: [{ status: 'not_modified' }] });

    gate.resolve();
    expect(await planning).toEqual([
      [{ name: 'notes', params: { text: 'held' } }],
    ]);
  } finally {
    gate.resolve();
    uninstall();
    for (const server of servers) server.close();
    await queryChunks([{ name: 'notes', params: { text: 'held' } }]);
    await decodeSync(
      Response.json({ responses: [{ status: 'not_modified' }] }),
      1
    );
  }
});
