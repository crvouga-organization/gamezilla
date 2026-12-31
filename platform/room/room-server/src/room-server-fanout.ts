import {
  MAX_COMMANDS_PER_FRAME,
  MAX_WELCOME_ENTRIES_PER_FRAME,
} from '@platform/room-shared/bounds';
import {
  entriesFor,
  privateEntryView,
  type RoomAudience,
  RoomEventWithheld,
} from '@platform/room-shared/private-events';
import {
  emitTamperRefusal,
  type RoomConnection,
  type RoomTamperSink,
  rejectedFrame,
} from '@platform/room-shared/room-server-types';
import type {
  CommandDedupOutcome,
  RoomStorage,
} from '@platform/room-shared/server-core-storage';
import type {
  LogEntry,
  RoomActor,
  RoomEvent,
} from '@platform/room-shared/types';
import { ROOM_ERROR_TYPE } from '@platform/room-shared/types';
import type { Unsaved } from '@platform/room-shared/unsaved';
import { ROOM_WIRE_KIND, WIRE_VERSION } from '@platform/room-shared/wire';
import { hasAuthority, readsHistory } from './room-server-connections';
import { unsavedIn } from './room-server-unsaved';

type Sender = (payload: unknown) => void;

export type EntryView = (entries: readonly LogEntry[]) => readonly LogEntry[];

export function viewOf<E extends RoomEvent>(
  module: RoomAudience<E>,
  conn: RoomConnection
): EntryView {
  return (entries) => entriesFor(module, entries, conn.actor.id);
}

function hidesCommandMetadata(
  commits: readonly {
    readonly actorId?: string;
    readonly entries: readonly LogEntry[];
  }[],
  projected: readonly LogEntry[],
  actorId: string | undefined
): boolean {
  let offset = 0;
  for (const commit of commits) {
    const slice = projected.slice(offset, offset + commit.entries.length);
    offset += commit.entries.length;
    const isAuthor =
      actorId !== undefined &&
      commit.actorId !== undefined &&
      commit.actorId === actorId;
    if (
      !isAuthor &&
      slice.length > 0 &&
      slice.every((entry) => RoomEventWithheld.is(entry.event))
    ) {
      return true;
    }
  }
  return false;
}

type CommittedBatchItem<E extends RoomEvent = RoomEvent> = {
  readonly commandId: string;
  readonly actorId?: string;
  readonly entries: readonly LogEntry<E>[];
};

function committedCommandAbout<E extends RoomEvent>(
  commits: readonly CommittedBatchItem<E>[]
) {
  const [only] = commits;
  return commits.length === 1 && only !== undefined
    ? { commandId: only.commandId }
    : {
        commands: commits.map(({ commandId, entries }) => ({
          id: commandId,
          events: entries.length,
        })),
      };
}

export function sendCommitted<E extends RoomEvent>(args: {
  readonly connections: Map<string, RoomConnection>;
  readonly module: RoomAudience<E>;
  readonly commits: readonly CommittedBatchItem<E>[];
  readonly reads: (connection: RoomConnection) => boolean;
  readonly waiting: { readonly unsaved?: Unsaved };
}): void {
  const about = committedCommandAbout(args.commits);
  const committed = args.commits.flatMap(({ entries }) => entries);
  const frame = (
    conn: RoomConnection,
    entries: readonly LogEntry[],
    includeAbout: boolean
  ) => ({
    v: WIRE_VERSION,
    kind: ROOM_WIRE_KIND.committed,
    ...(includeAbout ? about : {}),
    ...(conn.keepsEntries?.() === true ? args.waiting : {}),
    entries,
  });
  const view = privateEntryView(args.module, committed);
  if (view === null) {
    const publicFrame = {
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.committed,
      ...about,
      entries: committed,
    };
    const keeperFrame =
      args.waiting.unsaved === undefined
        ? publicFrame
        : { ...publicFrame, ...args.waiting };
    sendToEachConnection(
      args.connections,
      (conn) => (conn.keepsEntries?.() === true ? keeperFrame : publicFrame),
      args.reads
    );
    return;
  }
  sendToEachConnection(
    args.connections,
    (conn) => {
      const projected = view(conn.actor.id);
      return frame(
        conn,
        projected,
        !hidesCommandMetadata(args.commits, projected, conn.actor.id)
      );
    },
    args.reads
  );
}

export async function sendConnectionWelcome(args: {
  readonly connection: RoomConnection;
  readonly storage: RoomStorage;
  readonly topic: string;
  readonly fromSeq: number;
  readonly roster: readonly RoomActor[];
  readonly available: () => boolean;
  readonly tip: () => Promise<number>;
  readonly view: EntryView;
  readonly onTamper?: RoomTamperSink;
}): Promise<void> {
  const connection = args.connection;
  if (connection.view.mode === 'presence' || !args.available()) {
    if (connection.view.mode === 'presence') {
      connection.send({
        v: WIRE_VERSION,
        kind: ROOM_WIRE_KIND.welcome,
        fromSeq: 0,
        lastSeq: 0,
        entries: [],
      });
    }
    connection.send({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.roster,
      clients: args.roster,
    });
    return;
  }
  await sendWelcomeFrame({
    storage: args.storage,
    topic: args.topic,
    fromSeq: args.fromSeq,
    send: (frame) => {
      if (args.available()) connection.send(frame);
    },
    roster: args.roster,
    tip: args.tip,
    view: args.view,
    includeUnsaved: connection.keepsEntries?.() === true,
    ...(args.onTamper === undefined ? {} : { onTamper: args.onTamper }),
  });
}

async function sendWelcomeFrame(args: {
  readonly storage: RoomStorage;
  readonly topic: string;
  readonly fromSeq: number;
  readonly send: Sender;
  readonly roster: readonly RoomActor[];
  readonly tip: () => Promise<number>;
  readonly view: EntryView;
  readonly includeUnsaved: boolean;
  readonly onTamper?: RoomTamperSink;
}): Promise<void> {
  try {
    const entries = await args.storage.loadEventsAfter(
      args.topic,
      args.fromSeq,
      MAX_WELCOME_ENTRIES_PER_FRAME
    );
    const lastSeq = await args.tip();
    const isComplete = (entries.at(-1)?.seq ?? args.fromSeq) === lastSeq;
    args.send({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.welcome,
      fromSeq: args.fromSeq,
      lastSeq,
      entries: args.view(entries),
      commandsPerFrame: MAX_COMMANDS_PER_FRAME,
      ...(isComplete && args.includeUnsaved
        ? await unsavedIn(args.storage.unsaved, args.topic)
        : {}),
    });
    args.send({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.roster,
      clients: args.roster,
    });
  } catch {
    emitTamperRefusal(
      {
        code: 'welcome_internal_error',
        layer: 'room-server',
        reason: 'welcome frame construction failed',
      },
      args.onTamper
    );
    args.send({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.rejected,
      commandId: '__welcome__',
      error: {
        type: ROOM_ERROR_TYPE.internal,
        reason: 'welcome_unavailable',
      },
    });
  }
}

export function broadcastFrame(
  connections: Map<string, RoomConnection>,
  frame: { readonly kind: string; readonly [field: string]: unknown }
): void {
  const authority = hasAuthority(connections);
  broadcastToConnections(
    connections,
    frame,
    (conn) =>
      readsHistory(conn, authority) || frame.kind === ROOM_WIRE_KIND.roster
  );
}

export function broadcastToConnections<
  T extends { readonly id: string; readonly send: Sender },
>(
  connections: Map<string, T>,
  payload: unknown,
  accepts: (connection: T) => boolean
): void {
  sendToEachConnection(connections, () => payload, accepts);
}

function sendToEachConnection<
  T extends { readonly id: string; readonly send: Sender },
>(
  connections: Map<string, T>,
  frameFor: (connection: T) => unknown,
  accepts: (connection: T) => boolean
): void {
  let dead: string[] | null = null;
  for (const conn of connections.values()) {
    if (!accepts(conn)) continue;
    try {
      conn.send(frameFor(conn));
    } catch {
      (dead ??= []).push(conn.id);
    }
  }
  if (dead !== null) {
    for (const id of dead) connections.delete(id);
  }
}

export type DedupReplayOptions = {
  readonly view: EntryView;
  readonly actorId?: string;
  readonly onTamper?: RoomTamperSink;
};

export function sendDedupReplay(
  send: RoomConnection['send'],
  commandId: string,
  prior: CommandDedupOutcome,
  options: DedupReplayOptions
): void {
  if (prior.kind === 'committed') {
    const projected = options.view(prior.entries);
    const originActorId = prior.entries[0]?.actor?.id;
    const hideMetadata = hidesCommandMetadata(
      [
        {
          ...(originActorId === undefined ? {} : { actorId: originActorId }),
          entries: prior.entries,
        },
      ],
      projected,
      options.actorId
    );
    send({
      v: WIRE_VERSION,
      kind: ROOM_WIRE_KIND.committed,
      ...(hideMetadata ? {} : { commandId }),
      entries: projected,
    });
    return;
  }
  const { actorId, onTamper } = options;
  if (
    actorId !== undefined &&
    prior.actorId !== undefined &&
    prior.actorId === actorId
  ) {
    send(rejectedFrame(commandId, prior.error));
    return;
  }
  if (
    actorId !== undefined &&
    prior.actorId !== undefined &&
    prior.actorId !== actorId
  ) {
    emitTamperRefusal(
      {
        code: 'dedup_cross_actor_probe',
        layer: 'room-server',
        reason: 'non-originator attempted to replay rejected command id',
      },
      onTamper
    );
  }
  send(
    rejectedFrame(commandId, {
      type: ROOM_ERROR_TYPE.conflict,
      reason: 'command already decided',
    })
  );
}
