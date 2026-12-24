import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import {
  currentGoldenLog,
  readGoldenLog,
} from '@platform/room-formal-harness/golden-log';
import { gameRoomModule } from '@platform/room-harness/game-room';
import { RoomServer } from '@platform/room-server/room-server';
import { createTimerScheduleStack } from '@platform/room-shared/timer-schedule-stack';
import type { RoomState } from '@platform/room-shared/types';

test('a log committed by an earlier release still hydrates to the same state', async () => {
  const golden = readGoldenLog();
  const storage = new InMemoryRoomStorage();
  for (const entry of golden.entries)
    await storage.commitCommand('room:golden', `stored-${String(entry.seq)}`, [
      entry,
    ]);
  const { clock, timers } = createHarnessClock({ startMs: 1 });
  const schedule = createTimerScheduleStack({
    clock,
    timers,
    createId: () => 'wake',
    topic: 'room:golden',
  });
  const server = new RoomServer<RoomState, Message, Message, string>({
    topic: 'room:golden',
    module: gameRoomModule,
    storage,
    clock,
    timers,
    effectHandlers: [schedule.handler],
  });
  await server.ready;
  expect(gameRoomModule.hash(server.getCommittedState())).toBe(
    golden.stateHash
  );
  server.dispose();
  schedule.dispose();
});

test('the committed golden log is exactly what the current release writes', async () => {
  expect(await currentGoldenLog()).toEqual(readGoldenLog());
});
