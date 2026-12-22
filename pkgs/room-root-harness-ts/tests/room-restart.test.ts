import { describe, expect, test } from 'bun:test';
import { serverKill } from '@pkgs/room-root-harness-ts/effective-actions';
import { expectInSync } from '@pkgs/room-root-harness-ts/expect-in-sync';
import {
  AddOne,
  readMatchStatus,
  readTally,
  StartMatch,
} from '@pkgs/room-root-harness-ts/game-room';
import { inSync, serverCrashed } from '@pkgs/room-root-harness-ts/observations';
import { readClient, readServer } from '@pkgs/room-root-harness-ts/read-state';
import {
  addClient,
  crash,
  dispatch,
  serverCrash,
  serverRestart,
} from '@pkgs/room-root-harness-ts/room-actions';
import { exampleSystem } from '@pkgs/room-root-harness-ts/system';

describe('room restart fault', () => {
  test('a stopped room cannot run its match timer while every app is closed', async () => {
    // regression: room-harness-stopped-server-kept-timer
    await using s = await exampleSystem.run({ seed: 'stopped-match-timer' });
    for (const id of ['white', 'black'])
      await s.apply(addClient, { id, identity: id });
    await s.apply(dispatch, {
      clientId: 'white',
      payload: StartMatch({ whiteMs: 4000, blackMs: 4000 }),
    });
    await expectInSync(s);
    for (const id of ['white', 'black']) await s.apply(crash, id);
    await s.apply(serverCrash);
    await s.advanceTime(4000);
    expect(readMatchStatus(await readServer(s))).toBe('playing');
  });

  test('a crashed room is down until it restarts, then has its tally', async () => {
    await using s = await exampleSystem.run({ seed: 'room-restart' });
    for (const id of ['alice', 'bob']) {
      await s.apply(addClient, { id, identity: id });
    }
    await expectInSync(s);
    for (let i = 0; i < 2; i += 1) {
      await s.apply(dispatch, { clientId: 'alice', payload: AddOne({}) });
    }
    await expectInSync(s);

    await s.apply(serverCrash);
    expect(await s.read(serverCrashed)).toBe(true);

    await s.apply(serverRestart);
    expect(await s.read(serverCrashed)).toBe(false);
    await expectInSync(s);
    expect(readTally(await readServer(s))).toBe(2);
    for (const id of ['alice', 'bob']) {
      expect(readTally(await readClient(s, id))).toBe(2);
    }
  });
});

test('matching hashes do not establish convergence while a replica is crashed', async () => {
  await using run = await exampleSystem.run({ seed: 'unavailable' });
  await run.apply(addClient, { id: 'alice' });
  await expectInSync(run);
  await run.apply(crash, 'alice');
  expect(await run.read(inSync)).toBe(false);
  await expectInSync(run);
});

test('a replayed command must retain its original actor even when its sequence exists', async () => {
  await using run = await exampleSystem.run({ seed: 'dedup-actor' });
  await run.apply(addClient, { id: 'alice' });
  await run.apply(dispatch, { clientId: 'alice', payload: AddOne({}) });
  await expectInSync(run);
  const kit = await run.read((s) => s.kit);
  const snapshot = kit.storage.exportTopic(kit.topic);
  const first = snapshot?.entries[0];
  if (!first || !snapshot?.dedup) throw new Error('Missing committed command');
  const original = { ...snapshot, dedup: snapshot.dedup };
  try {
    kit.storage.replaceTopic(kit.topic, {
      ...original,
      dedup: {
        ...original.dedup,
        forged: {
          kind: 'committed',
          entries: [{ ...first, actor: { id: 'other', clientId: 'other' } }],
        },
      },
    });
    expect(await kit.checkInvariants()).toMatchObject({
      invariant: 'command-id-dedup-stable',
    });
  } finally {
    kit.storage.replaceTopic(kit.topic, original);
  }
});

test('a room stopped without warning keeps every committed command and no pause of its own', async () => {
  await using s = await exampleSystem.run({ seed: 'killed-room' });
  for (const id of ['white', 'black'])
    await s.apply(addClient, { id, identity: id });
  await s.apply(dispatch, {
    clientId: 'white',
    payload: StartMatch({ whiteMs: 4000, blackMs: 4000 }),
  });
  await expectInSync(s);
  const committed = await s.read(({ kit }) =>
    kit.storage.getLastSeq(kit.topic)
  );
  await s.apply(serverKill);
  expect(await s.read(serverCrashed)).toBe(true);
  expect(await s.read(({ kit }) => kit.storage.getLastSeq(kit.topic))).toBe(
    committed
  );
  await s.apply(serverRestart);
  await expectInSync(s);
  expect(readMatchStatus(await readServer(s))).toBe('playing');
});
