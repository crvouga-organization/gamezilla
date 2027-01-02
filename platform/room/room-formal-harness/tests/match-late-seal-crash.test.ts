import { expect, test } from 'bun:test';
import type { ReturnedEntries } from '@platform/room-shared/unsaved';
import {
  buildChessMove,
  createMatchCrashWorld,
  deviceReturns,
  ResignCrashMatch,
  StartCrashMatch,
} from './match-crash-world';

async function recoverWithStaleKeeper() {
  const world = await createMatchCrashWorld();
  await world.connect('alice');
  await world.connect('bob');
  await world.send(
    'alice',
    StartCrashMatch({ whiteMs: 300_000, blackMs: 300_000, timed: false })
  );
  for (let at = 0; at < 4; at += 1)
    await world.send(at % 2 === 0 ? 'alice' : 'bob', buildChessMove(at));
  world.device('bob').dropIncoming = true;
  await world.send('alice', buildChessMove(4));
  expect(world.state()?.rev).toBe(5);
  expect(world.device('alice').log).toHaveLength(6);
  expect(world.device('bob').log).toHaveLength(5);
  world.device('bob').dropIncoming = false;
  await world.crash();
  await world.connect('bob');
  return world;
}

test('an unopposed late keeper restores a room-sealed move after settle and sleep', async () => {
  const world = await recoverWithStaleKeeper();
  const originalTs = world.device('alice').log.at(-1)?.ts;
  await world.advance(10_000);
  await world.sync('bob');
  expect(world.server().missesEntries).toBe(false);
  expect(world.state()?.rev).toBe(4);
  await world.sleep();
  await world.connect('alice');
  expect(world.state()?.rev).toBe(5);
  const saved = await world.savedLog();
  expect(saved).toHaveLength(6);
  expect(saved.at(-1)?.ts).toBe(originalTs);
  await world.connect('bob');
  expect(world.device('bob').log).toHaveLength(6);
});

test('a new move after settle invalidates the late seal and refuses stale or forged returns', async () => {
  const world = await recoverWithStaleKeeper();
  const stale = deviceReturns(world.device('alice'));
  if (stale === null) throw new Error('expected sealed returns');
  const last = stale.entries.at(-1);
  if (last === undefined) throw new Error('expected last entry');
  const forged: ReturnedEntries = {
    ...stale,
    ids: [...stale.ids, 'forged-late'],
    entries: [...stale.entries, { ...last, seq: last.seq + 1 }],
  };
  await world.advance(10_000);
  await world.sync('bob');
  expect(world.server().missesEntries).toBe(false);
  expect(world.state()?.rev).toBe(4);
  await world.attach('alice');
  await world.sync('alice', { returns: forged });
  expect(world.state()?.rev).toBe(4);
  expect(await world.savedLog()).toHaveLength(5);
  await world.send('bob', ResignCrashMatch({}));
  expect(world.state()?.rev).toBe(5);
  expect(world.state()?.outcome).toBe('white');
  await world.sync('alice', { returns: stale });
  expect(world.state()?.rev).toBe(5);
  expect(world.state()?.outcome).toBe('white');
  const saved = await world.savedLog();
  expect(saved).toHaveLength(6);
  expect(world.device('alice').log.map((entry) => entry.seq)).toEqual(
    saved.map((entry) => entry.seq)
  );
  expect(world.device('bob').log.map((entry) => entry.seq)).toEqual(
    saved.map((entry) => entry.seq)
  );
});
