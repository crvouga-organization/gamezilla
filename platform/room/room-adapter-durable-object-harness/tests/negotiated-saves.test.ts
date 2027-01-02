import { expect, test } from 'bun:test';
import {
  createMessageNamespace,
  isPlainRecord,
} from '@platform/message-shared/message';
import {
  confirmed,
  play,
  playInTurn,
  savedLog,
  turns,
  twoPhones,
} from './turns';

test.each([
  { legacy: true, writes: 3 },
  { legacy: false, writes: 2 },
])(
  '100 moves including the final decision cost $writes writes with legacy keeper = $legacy',
  async ({ legacy, writes }) => {
    const { world, bob, phones } = await twoPhones();
    await world.leave(bob);
    if (legacy)
      bob.link.changing = (frame) =>
        isPlainRecord(frame) ? { ...frame, entryLimit: undefined } : frame;
    await world.reconnect(bob);
    world.kv.rowsWritten = 0;
    await playInTurn(world, phones, 99);
    await play(world, bob, { ends: true });
    expect(phones.map(confirmed)).toEqual([100, 100]);
    expect(world.kv.rowsWritten).toBe(writes);
    expect((await savedLog(world)).length).toBe(100);
    expect(world.failures).toEqual([]);
  }
);

test('both phones recover all 120 held moves after sleep and a crash', async () => {
  const { world, phones, alice, bob } = await twoPhones();
  await playInTurn(world, phones, 80);
  expect(await world.sleep()).toBe(true);
  await playInTurn(world, phones, 41);
  expect((await savedLog(world)).length).toBe(1);
  expect(world.kv.rowsWritten).toBe(1);
  await world.crash();
  await world.reconnect(alice);
  await world.reconnect(bob);
  expect((await savedLog(world)).length).toBe(121);
  expect(phones.map(confirmed)).toEqual([121, 121]);
  expect(world.failures).toEqual([]);
});

test('a no-op service send does not prematurely flush waiting moves', async () => {
  const Noop = createMessageNamespace('turns')(
    'noop',
    (v): v is Record<string, never> =>
      typeof v === 'object' && v !== null && !Array.isArray(v)
  );
  const { world, phones } = await twoPhones({
    decide(state, command) {
      if (Noop.is(command.payload)) return { ok: true, events: [] };
      return turns.decide(state, command, 'alice');
    },
  });
  await playInTurn(world, phones, 4);
  expect((await savedLog(world)).length).toBe(1);
  const before = world.kv.rowsWritten;
  const answer = await world.serve({
    operation: 'send',
    commandId: 'noop-1',
    payload: Noop({}),
  });
  expect(answer.status).toBe(200);
  expect((await savedLog(world)).length).toBe(1);
  expect(world.kv.rowsWritten).toBe(before);
  await world.serve({ operation: 'read' });
  expect((await savedLog(world)).length).toBe(4);
});
