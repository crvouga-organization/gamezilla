import type { LiveHub } from '@platform/device-model-harness/live-hub';
import { openHub } from '@platform/device-model-harness/live-hub';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import { readTopicPositions } from '@platform/sync-engine-server/topic-positions';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { APP } from '@product/app-shell-shared/app-subs';
import type {
  Probe,
  Trouble,
} from '@product/command-contents-harness/connection';
import {
  connectionsTo,
  connectionTo,
} from '@product/command-contents-harness/connection';
import type {
  Contents,
  Database,
  Image,
} from '@product/command-contents-harness/database';
import { copyOf, rowsOf } from '@product/command-contents-harness/database';
import { recordWrites } from '@product/command-contents-harness/written-tables';
import { inVirtualTime } from './in-virtual-time';
import type { Service } from './product-server';
import { openService } from './product-server';
import type { RoomImage, Rooms } from './rooms';
import { openRooms } from './rooms';
import type { StartingPoint } from './starting-point';
import { PAYMENTS } from './starting-point';
import type { Files } from './surroundings';

export type Place = {
  readonly database: Database;
  readonly rooms: Rooms;
  readonly files: Files;
  readonly written: Set<string>;
  readonly hub: LiveHub;
};

export type PlaceImage = {
  readonly database: Image;
  readonly rooms: RoomImage;
  readonly files: Files;
};

export type Snapshot = {
  readonly contents: Contents;
  readonly rooms: RoomImage;
  readonly files: Files;
};

export type Parts = {
  readonly app: typeof APP;
  readonly connection: (client: SqlClient) => SqlClient;
  readonly onDevice: (client: SqlClient) => SqlClient;
  readonly request: (request: Request) => Request;
  readonly askAgainMs?: number;
};

export const PRODUCTION_PARTS: Parts = {
  app: APP,
  connection: (client) => client,
  onDevice: (client) => client,
  request: (request) => request,
};

export type Setting = {
  readonly point: StartingPoint;
  readonly parts: Parts;
};

export type Stage = {
  readonly session: Session;
  readonly place: Place;
  readonly server: { service: Service };
};

const READ_OR_CONTROL: ReadonlySet<string> = new Set([
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
  'SAVEPOINT',
  'RELEASE',
]);
const ROW_WRITES: ReadonlySet<string> = new Set(['INSERT', 'UPDATE', 'DELETE']);
const HAS_CTE = /^\s*WITH\b/i;

export function openPlace(
  session: Session,
  { database, rooms, files }: PlaceImage
): Place {
  const written = new Set<string>();
  const copy = copyOf(database, () => session.ports.clock.now());
  copy.observeStatements(({ sql, command, rows, error }) => {
    if (error !== undefined) return;
    if (command !== undefined) {
      if (READ_OR_CONTROL.has(command)) return;
      if (command === 'SELECT' && !HAS_CTE.test(sql)) return;
      if (rows === 0 && ROW_WRITES.has(command) && !HAS_CTE.test(sql)) return;
    }
    recordWrites(sql, written);
  });
  return {
    database: copy,
    rooms: openRooms(session, rooms),
    files: new Map(files),
    written,
    hub: openHub(session, (topics) =>
      readTopicPositions(connectionTo(copy), topics)
    ),
  };
}

export function imageOf({ database, rooms, files }: Place): PlaceImage {
  return {
    database: database.snapshot(),
    rooms: rooms.image(),
    files: new Map(files),
  };
}

function startServer(
  { point, parts }: Setting,
  session: Session,
  place: Place
): Promise<Service> {
  return openService(
    session,
    {
      connect: () => parts.connection(connectionTo(place.database)),
      hub: place.hub,
      rooms: place.rooms,
      files: place.files,
    },
    { app: parts.app, payments: PAYMENTS, moderators: point.moderators }
  );
}

export async function openStage(
  setting: Setting,
  session: Session,
  image: PlaceImage
): Promise<Stage> {
  const place = openPlace(session, image);
  session.onDispose(() => {
    place.rooms.close();
  });
  const service = await startServer(setting, session, place);
  return { session, place, server: { service } };
}

export async function anotherServer(
  setting: Setting,
  { session, place }: Stage
): Promise<Stage> {
  const service = await startServer(setting, session, place);
  return { session, place, server: { service } };
}

export async function elsewhere<T>(
  setting: Setting,
  { image, startMs }: { readonly image: PlaceImage; readonly startMs: number },
  work: (stage: Stage) => Promise<T>
): Promise<T> {
  const session = await virtualTimeRuntime({ startTime: startMs }).open(
    'elsewhere'
  );
  try {
    return await work(await openStage(setting, session, image));
  } finally {
    await session.dispose();
  }
}

export const nowOn = ({ session }: Pick<Stage, 'session'>): number =>
  session.ports.clock.now();

export function reread(
  { database, written }: Place,
  contents: Contents
): Contents {
  if (written.size === 0) return contents;
  const next = new Map(contents);
  for (const table of written)
    if (next.has(table)) next.set(table, rowsOf(database, table));
  written.clear();
  return next;
}

export function snapshotOf(place: Place, before: Contents): Snapshot {
  return {
    contents: reread(place, before),
    rooms: place.rooms.image(),
    files: new Map(place.files),
  };
}

export type Outcome<T> = {
  readonly value: T | null;
  readonly struck: boolean;
};

export function onStage<T>(
  setting: Setting,
  {
    stage,
    trouble,
    probe,
  }: {
    readonly stage: Stage;
    readonly trouble: Trouble;
    readonly probe?: Probe | undefined;
  },
  work: (service: Service) => Promise<T>
): Promise<Outcome<T>> {
  const { session, place, server } = stage;
  const { database, hub, rooms, files } = place;
  const { open, stopped, struck, retrying, isStopped } = connectionsTo(
    database,
    trouble,
    probe
  );
  const connect = () => setting.parts.connection(open());
  return inVirtualTime(session, async () => {
    const { service } = server;
    const value = await service.on(
      { connect, hub, rooms, files, retrying },
      () => Promise.race([work(service), stopped.then(() => null)])
    );
    if (isStopped())
      server.service = await startServer(setting, session, place);
    return { value, struck: struck() };
  });
}
