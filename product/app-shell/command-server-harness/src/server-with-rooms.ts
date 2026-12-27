import { syncOutboxSubscriptions } from '@platform/outbox-shared/subscriptions';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { BackgroundWork } from '@platform/test-runtime-shared/background-work';
import { createBackgroundWork } from '@platform/test-runtime-shared/background-work';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import { waitQuiescence } from '@platform/test-runtime-shared/idle';
import { restingTimers } from '@platform/test-runtime-shared/resting-timers';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { CommandServer, CommandServerParts } from './command-server';
import { openCommandServer, registryOf } from './command-server';
import type { OutboxRounds } from './outbox-rounds';
import type { RoomCalls } from './room-calls';
import { createRoomCalls } from './room-calls';
import type { ServerDatabases } from './server-database';
import type { RoomPlan, ServerRooms } from './server-rooms';
import { createServerRooms } from './server-rooms';
import type { SaveWitness, ServerSaves } from './server-saves';
import { createServerSaves } from './server-saves';
import type { Travel } from './travel';
import { createTravel } from './travel';

export type ServerWithRooms<Parts extends CommandServerParts> = {
  readonly session: Session;
  readonly travel: Travel;
  readonly faults: FaultRecorder;
  readonly background: BackgroundWork;
  readonly db: SqlClient;
  readonly saves: ServerSaves;
  readonly rooms: ServerRooms;
  readonly calls: RoomCalls;
  readonly server: CommandServer;
  readonly parts: Parts;
};

const MOST_TURNS = 400;

export async function comeToRest({
  session,
  travel,
  background,
}: Pick<
  ServerWithRooms<CommandServerParts>,
  'session' | 'travel' | 'background'
>): Promise<void> {
  for (let turn = 0; turn < MOST_TURNS; turn += 1) {
    await waitQuiescence();
    if (travel.underway() === 0) {
      background.complain();
      return;
    }
    await session.waitForIdle();
  }
  throw new Error('the server and its rooms do not come to rest');
}

export async function openServerWithRooms<
  Parts extends CommandServerParts,
>(args: {
  readonly session: Session;
  readonly databases: ServerDatabases;
  readonly rooms: RoomPlan;
  readonly witness: SaveWitness;
  readonly partsWith: (rooms: RoomServicePort) => Parts;
}): Promise<ServerWithRooms<Parts>> {
  const { session, databases, witness, partsWith } = args;
  const timers = restingTimers(session);
  const travel = createTravel(timers);
  const faults = createFaultRecorder();
  const background = createBackgroundWork();
  const db = await databases.open(session);
  const outgoing: { rounds: OutboxRounds | null } = { rounds: null };
  const saves = createServerSaves({
    db,
    travel,
    faults,
    witness,
    saved: () => outgoing.rounds?.lookAgain(),
  });
  const rooms = createServerRooms({ ...args.rooms, session, timers });
  const calls = createRoomCalls({
    rooms: rooms.port,
    travel,
    faults,
    mayBeLate: () => !saves.isOpen(),
  });
  const parts = partsWith(calls.rooms);
  await syncOutboxSubscriptions(db, {
    clock: session.ports.clock,
    registry: registryOf(parts.consumers),
  });
  const server = openCommandServer({
    session,
    timers,
    travel,
    faults,
    saves,
    background,
    parts,
  });
  outgoing.rounds = server.rounds;
  return {
    session,
    travel,
    faults,
    background,
    db,
    saves,
    rooms,
    calls,
    server,
    parts,
  };
}
