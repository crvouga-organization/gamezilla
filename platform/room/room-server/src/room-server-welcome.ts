import {
  MAX_COMMANDS_PER_FRAME,
  MAX_WELCOME_ENTRIES_PER_FRAME,
} from '@platform/room-shared/bounds';
import type { RoomConnection } from '@platform/room-shared/room-server-types';
import {
  emitTamperRefusal,
  type RoomTamperSink,
} from '@platform/room-shared/room-server-types';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type { LogEntry, RoomActor } from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import { hasAuthority, readsHistory } from './room-server-connections';
import { sendConnectionWelcome } from './room-server-fanout';
import { sessionGrantValid } from './session-grant';

type WelcomeView = Parameters<typeof sendConnectionWelcome>[0]['view'];

export type WelcomePorts = {
  readonly connections: ReadonlyMap<string, RoomConnection>;
  readonly storage: RoomStorage;
  readonly topic: string;
  readonly getRoster: () => readonly RoomActor[];
  readonly tip: () => Promise<number>;
  readonly view: (connection: RoomConnection) => WelcomeView;
  readonly now?: () => number;
  readonly onTamper?: RoomTamperSink;
};

export function sendStartOver(conn: RoomConnection, fromSeq: number): void {
  conn.send({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.welcome,
    fromSeq,
    lastSeq: 0,
    entries: [],
  });
}

export async function welcomeConnection(
  ports: WelcomePorts,
  connectionId: string,
  fromSeq: number
): Promise<void> {
  const conn = ports.connections.get(connectionId);
  if (conn === undefined) return;
  await sendConnectionWelcome({
    connection: conn,
    storage: ports.storage,
    topic: ports.topic,
    fromSeq,
    available: () => readsHistory(conn, hasAuthority(ports.connections)),
    roster: ports.getRoster(),
    tip: ports.tip,
    view: ports.view(conn),
    ...(ports.onTamper === undefined ? {} : { onTamper: ports.onTamper }),
  });
}

function sendRosterOnly(
  dependents: readonly RoomConnection[],
  ports: WelcomePorts,
  roster: readonly RoomActor[]
): void {
  for (const conn of dependents) {
    if (ports.connections.get(conn.id) !== conn) continue;
    conn.send({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.roster,
      clients: roster,
    });
  }
}

function sendWelcomeRejected(
  dependents: readonly RoomConnection[],
  ports: WelcomePorts,
  _err: unknown
): void {
  emitTamperRefusal(
    {
      code: 'welcome_internal_error',
      layer: 'room-server',
      reason: 'dependent welcome failed',
    },
    ports.onTamper
  );
  const error = {
    type: ROOM_ERROR_TYPE.internal,
    reason: 'welcome_unavailable',
  };
  const authority = hasAuthority(ports.connections);
  for (const conn of dependents) {
    if (ports.connections.get(conn.id) !== conn) continue;
    if (!readsHistory(conn, authority)) continue;
    if (ports.now !== undefined && !sessionGrantValid(conn.grants, ports.now()))
      continue;
    conn.send({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.rejected,
      commandId: '__welcome__',
      error,
    });
  }
}

function fanOutWelcome(args: {
  readonly dependents: readonly RoomConnection[];
  readonly ports: WelcomePorts;
  readonly entries: readonly LogEntry[];
  readonly lastSeq: number;
}): void {
  const { dependents, ports, entries, lastSeq } = args;
  const roster = ports.getRoster();
  const authority = hasAuthority(ports.connections);
  for (const conn of dependents) {
    if (ports.connections.get(conn.id) !== conn) continue;
    if (ports.now !== undefined && !sessionGrantValid(conn.grants, ports.now()))
      continue;
    if (!readsHistory(conn, authority)) {
      conn.send({
        v: WIRE_VERSION,
        kind: ROOM_WIRE_KIND.roster,
        clients: roster,
      });
      continue;
    }
    conn.send({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.welcome,
      fromSeq: 0,
      lastSeq,
      entries: ports.view(conn)(entries),
      commandsPerFrame: MAX_COMMANDS_PER_FRAME,
    });
    conn.send({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.roster,
      clients: roster,
    });
  }
}

export async function welcomeDependentConnections(
  ports: WelcomePorts
): Promise<void> {
  const dependents = [...ports.connections.values()].filter(
    (conn) =>
      conn.view.mode === 'dependent' || conn.view.mode === 'dependent-read'
  );
  if (dependents.length === 0) return;
  if (!hasAuthority(ports.connections)) {
    sendRosterOnly(dependents, ports, ports.getRoster());
    return;
  }
  try {
    const entries = await ports.storage.loadEventsAfter(
      ports.topic,
      0,
      MAX_WELCOME_ENTRIES_PER_FRAME
    );
    const lastSeq = await ports.tip();
    fanOutWelcome({ dependents, ports, entries, lastSeq });
  } catch (err: unknown) {
    sendWelcomeRejected(dependents, ports, err);
  }
}
