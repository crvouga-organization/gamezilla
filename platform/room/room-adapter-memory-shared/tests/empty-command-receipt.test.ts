import { expect, test } from 'bun:test';
import { createMessageNamespace } from '@platform/message-shared/message';
import { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import type { LogEntry } from '@platform/room-shared/types';

test('an accepted no-op keeps its retry verdict without growing history', async () => {
  const storage = new InMemoryRoomStorage();
  await storage.commitCommand('room:one', 'no-op', []);
  expect(await storage.getDedupOutcome('room:one', 'no-op')).toEqual({
    kind: 'committed',
    entries: [],
  });
  expect(await storage.getLastSeq('room:one')).toBe(0);
  expect(await storage.loadEventsAfter('room:one', 0)).toEqual([]);
});

const Moved = createMessageNamespace('game')(
  'moved',
  (value): value is number => typeof value === 'number'
);

const moved = (seq: number): LogEntry => ({
  seq,
  event: Moved(seq),
});

test('commands saved together are saved whole or not at all', async () => {
  const storage = new InMemoryRoomStorage();
  const broken = [
    { commandId: 'first', entries: [moved(1)] },
    { commandId: 'second', entries: [moved(3)] },
  ];
  await expect(storage.commitCommands('room:one', broken)).rejects.toThrow(
    'seq gap'
  );
  expect(await storage.getLastSeq('room:one')).toBe(0);
  expect(await storage.getDedupOutcome('room:one', 'first')).toBeNull();

  await storage.commitCommand('room:one', 'before', [moved(1)]);
  await expect(
    storage.commitCommands('room:one', [
      { commandId: 'first', entries: [moved(2)] },
      { commandId: 'second', entries: [moved(4)] },
    ])
  ).rejects.toThrow('seq gap');
  expect(await storage.loadEventsAfter('room:one', 0)).toEqual([moved(1)]);
  expect(await storage.getDedupOutcome('room:one', 'first')).toBeNull();

  await storage.commitCommands('room:one', [
    { commandId: 'first', entries: [moved(2)] },
    { commandId: 'second', entries: [moved(3)] },
  ]);
  expect(await storage.getLastSeq('room:one')).toBe(3);
});
