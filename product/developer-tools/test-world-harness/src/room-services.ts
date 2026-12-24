import type { EnvTime } from '@product/app-module-shared/sync';
import type { AuthProviderModule } from '@platform/sign-in-shared/auth-provider-module';
import type { Timers } from '@platform/clock-shared/types';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { SecretStore } from '@platform/secret-store-shared/interface';
import type { HarnessComposition, HarnessRoomNode } from './composition';
import { noRoomNode } from './composition';
import { harnessRoomGateway } from './room-gateway';
import type { HarnessSql } from './sql-types';

function buildRoomServerEnv(args: {
  readonly session: Session;
  readonly seed: bigint;
  readonly timers: Timers;
}): EnvTime {
  const { session, seed, timers } = args;
  return {
    clock: session.ports.clock,
    timers,
    createId: session.ports.createId,
    random: session.ports.random,
    seed,
  };
}
export function createHarnessRooms(args: {
  readonly session: Session;
  readonly composition: HarnessComposition;
  readonly seed: bigint;
  readonly timers: Timers;
  readonly serverSql: HarnessSql;
  readonly auth?: AuthProviderModule | undefined;
  readonly secrets?: SecretStore | undefined;
  readonly serverRooms?: RoomServicePort | undefined;
}) {
  const { session, composition, seed, timers, serverSql, auth, secrets } = args;
  if (args.serverRooms !== undefined) {
    return {
      roomNode: { ...noRoomNode(composition.name), services: args.serverRooms },
      rooms: args.serverRooms,
    };
  }
  const rooms: RoomServicePort = {
    setAvailability: (topic, available) =>
      roomNode.services.setAvailability(topic, available),
    read: (topic) => roomNode.services.read(topic),
    hasAuthority: (topic) => roomNode.services.hasAuthority(topic),
    send: (topic, id, payload) => roomNode.services.send(topic, id, payload),
    eraseIdentity: (topic, identity, replacement) =>
      roomNode.services.eraseIdentity(topic, identity, replacement),
    disconnect: (topic, identity) =>
      roomNode.services.disconnect(topic, identity),
    sendAndDisconnect: (topic, id, payload, identity) =>
      roomNode.services.sendAndDisconnect(topic, id, payload, identity),
  };
  const roomNode: HarnessRoomNode =
    composition.roomNode?.(
      buildRoomServerEnv({ session, seed, timers }),
      harnessRoomGateway({
        composition,
        serverSql,
        clock: session.ports.clock,
        createId: session.ports.createId,
        rooms,
        ...(auth === undefined ? {} : { auth }),
        ...(secrets === undefined ? {} : { secrets }),
      })
    ) ?? noRoomNode(composition.name);
  return { roomNode, rooms };
}
