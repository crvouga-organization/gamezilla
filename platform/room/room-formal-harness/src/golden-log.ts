// @io-wall-ok filesystem
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { isNamespacedKeyword } from '@platform/keyword-shared/keyword';
import type { Message } from '@platform/message-shared/message';
import { InMemoryRoomStorage } from '@platform/room-adapter-memory-shared/room-storage';
import {
  AddOne,
  ClaimRoom,
  gameRoomModule,
  Move,
  StartMatch,
  TakeOne,
  TurnAway,
} from '@platform/room-harness/game-room';
import { SealNote } from '@platform/room-harness/game-room-notes';
import { RoomServer } from '@platform/room-server/room-server';
import { createTimerScheduleStack } from '@platform/room-shared/timer-schedule-stack';
import type { LogEntry, RoomState } from '@platform/room-shared/types';
import { FORMAL_DIR } from './formal-tools';
import { type Guard, parseWith, shape } from './json-guard';
import { anything, list, num, optional, text } from './value-guards';

const GOLDEN_LOG_PATH = join(FORMAL_DIR, 'golden', 'game-room-log.json');

export type GoldenLog = {
  readonly module: string;
  readonly entries: readonly LogEntry[];
  readonly stateHash: string;
};

const goldenLogGuard: Guard<GoldenLog> = shape({
  module: text,
  entries: list(
    shape({
      seq: num,
      event: shape({ type: isNamespacedKeyword, payload: anything }),
      actor: optional(shape({ id: text, clientId: text })),
      ts: optional(num),
    })
  ),
  stateHash: text,
});

const SCRIPT: readonly { readonly as: string; readonly payload: Message }[] = [
  { as: 'alice', payload: ClaimRoom({}) },
  { as: 'alice', payload: AddOne({}) },
  { as: 'bob', payload: AddOne({}) },
  { as: 'bob', payload: TakeOne({}) },
  { as: 'alice', payload: SealNote({ to: 'bob', text: 'for bob' }) },
  { as: 'alice', payload: TurnAway({ person: 'eve' }) },
  { as: 'white', payload: StartMatch({ whiteMs: 60_000, blackMs: 60_000 }) },
  { as: 'white', payload: Move({}) },
  { as: 'black', payload: Move({}) },
];

export async function currentGoldenLog(): Promise<GoldenLog> {
  const storage = new InMemoryRoomStorage();
  const { clock, timers } = createHarnessClock({ startMs: 1_000 });
  const schedule = createTimerScheduleStack({
    clock,
    timers,
    createId: () => 'golden-wake',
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
  schedule.bindInject((command) => server.injectCommand(command));
  await server.ready;
  for (const [index, step] of SCRIPT.entries()) {
    clock.advance(1_000);
    await server.injectCommand({
      id: `golden-${String(index)}`,
      payload: step.payload,
      identity: step.as,
    });
  }
  const entries = await storage.loadEventsAfter('room:golden', 0);
  const stateHash = gameRoomModule.hash(server.getCommittedState());
  server.dispose();
  schedule.dispose();
  return { module: gameRoomModule.name, entries, stateHash };
}

export function readGoldenLog(): GoldenLog {
  return parseWith(
    goldenLogGuard,
    JSON.parse(readFileSync(GOLDEN_LOG_PATH, 'utf8')),
    GOLDEN_LOG_PATH
  );
}

export async function regenerateGoldenLog(): Promise<void> {
  writeFileSync(
    GOLDEN_LOG_PATH,
    `${JSON.stringify(await currentGoldenLog(), null, 2)}\n`
  );
}
