import { expect, test } from 'bun:test';
import { isPlainRecord } from '@platform/message-shared/message';
import { confirmed, play, playInTurn, savedLog, twoPhones } from './turns';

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
