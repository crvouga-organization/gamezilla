import type { BackgroundWork } from '@libs/space-scenarios-harness-ts/background-work';
import { createBackgroundWork } from '@libs/space-scenarios-harness-ts/background-work';
import { restingTimers } from '@libs/space-scenarios-harness-ts/resting-timers';
import { waitQuiescence } from '@pkgs/harness-root-shared-ts/idle';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { syncOutboxSubscriptions } from '@pkgs/outbox-shared-ts/subscriptions';
import type { RoomServicePort } from '@pkgs/room-root-shared-ts/room-service';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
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
  const background = createBackgroundWork();
  const db = await databases.open(session);
  const outgoing: { rounds: OutboxRounds | null } = { rounds: null };
  const saves = createServerSaves({
    db,
    travel,
    witness,
    saved: () => outgoing.rounds?.lookAgain(),
  });
  const rooms = createServerRooms({ ...args.rooms, session, timers });
  const calls = createRoomCalls({
    rooms: rooms.port,
    travel,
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
    saves,
    background,
    parts,
  });
  outgoing.rounds = server.rounds;
  return {
    session,
    travel,
    background,
    db,
    saves,
    rooms,
    calls,
    server,
    parts,
  };
}
