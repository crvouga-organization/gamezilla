import {
  emitTamperRefusal,
  type RoomConnection,
  type RoomTamperSink,
  rejectedFrame,
} from '@platform/room-shared/room-server-types';
import type { RoomStorage } from '@platform/room-shared/server-core-storage';
import type { LogEntry } from '@platform/room-shared/types';
import { sessionExpired } from '@platform/room-shared/types';
import type { SyncFrame } from '@platform/room-shared/wire';
import type { Attached } from './attached-connection';
import type { MissingEntries } from './missing-entries';
import { takeBackEntries } from './room-server-unsaved';
import {
  sendStartOver,
  type WelcomePorts,
  welcomeConnection,
} from './room-server-welcome';
import { sessionGrantValid } from './session-grant';

export const WS_CLOSE_SESSION_EXPIRED = 4001;

export function closeExpiredConnections(
  connections: Map<string, RoomConnection>,
  now: number,
  onTamper?: RoomTamperSink
): void {
  for (const conn of [...connections.values()]) {
    if (sessionGrantValid(conn.grants, now)) continue;
    connections.delete(conn.id);
    emitTamperRefusal(
      {
        code: 'session_expired_socket',
        layer: 'room-server',
        reason: 'evicting connection with expired session grant',
      },
      onTamper
    );
    conn.close?.(WS_CLOSE_SESSION_EXPIRED, 'session expired');
  }
}

export function rejectIfSessionExpired(
  connections: Map<string, RoomConnection>,
  conn: RoomConnection,
  now: number,
  onTamper?: RoomTamperSink
): boolean {
  if (sessionGrantValid(conn.grants, now)) return false;
  conn.send(rejectedFrame('__sync__', sessionExpired()));
  connections.delete(conn.id);
  emitTamperRefusal(
    {
      code: 'session_expired_socket',
      layer: 'room-server',
      reason: 'closing connection with expired session grant on sync',
    },
    onTamper
  );
  conn.close?.(WS_CLOSE_SESSION_EXPIRED, 'session expired');
  return true;
}

export async function syncRoomConnection(
  conn: Attached,
  { fromSeq, returns, ...frame }: SyncFrame,
  deps: {
    readonly connections: Map<string, RoomConnection>;
    readonly storage: RoomStorage;
    readonly topic: string;
    readonly now: number;
    readonly lastSeq: number;
    readonly missing: MissingEntries;
    readonly welcomePorts: () => WelcomePorts;
    readonly restoreWith: (entries: readonly LogEntry[]) => Promise<void>;
    readonly settle: () => Promise<void>;
    readonly onTamper?: RoomTamperSink;
  }
): Promise<void> {
  if (rejectIfSessionExpired(deps.connections, conn, deps.now, deps.onTamper))
    return;
  const keepsEntries = frame.keepsEntries === true;
  if (keepsEntries) conn.keepEntries();
  else await deps.storage.unsaved?.save(deps.topic);
  const taken =
    returns === undefined
      ? null
      : await takeBackEntries(returns, {
          store: deps.storage.unsaved,
          topic: deps.topic,
          lastSeq: deps.lastSeq,
          restoreWith: deps.restoreWith,
          ...(deps.onTamper === undefined ? {} : { onTamper: deps.onTamper }),
        });
  if (
    deps.missing.hear(conn.actor.id, { keepsEntries, returned: taken })
      .isEverythingBack
  )
    await deps.settle();
  if (taken === 'refused') sendStartOver(conn, fromSeq);
  else await welcomeConnection(deps.welcomePorts(), conn.id, fromSeq);
}
