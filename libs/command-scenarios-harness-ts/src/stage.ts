import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { Contents, Database, Image, Trouble } from './database';
import { connectionTo, copyOf, rowsOf } from './database';
import type { Service } from './product-server';
import { inVirtualTime, openService } from './product-server';
import type { StartingPoint } from './starting-point';
import { PAYMENTS } from './starting-point';
import type { Files, RoomImage, Rooms } from './surroundings';
import { openRooms } from './surroundings';

export type Place = {
  readonly database: Database;
  readonly rooms: Rooms;
  readonly files: Files;
  readonly written: Set<string>;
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
  readonly connection: (client: SqlClient) => SqlClient;
  readonly request: (request: Request) => Request;
};

export const PRODUCTION_PARTS: Parts = {
  connection: (client) => client,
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

const WRITES =
  /(?:INSERT INTO|UPDATE|DELETE FROM|TRUNCATE(?: TABLE)?)\s+"?([a-z_]+)"?/gi;

export function openPlace(
  session: Session,
  { database, rooms, files }: PlaceImage
): Place {
  const written = new Set<string>();
  const copy = copyOf(database, () => session.ports.clock.now());
  copy.observeStatements(({ sql }) => {
    for (const [, table = ''] of sql.matchAll(WRITES))
      written.add(table.toLowerCase());
  });
  return {
    database: copy,
    rooms: openRooms(session, rooms),
    files: new Map(files),
    written,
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
      connect: () => parts.connection(connectionTo(place.database).client),
      rooms: place.rooms,
      files: place.files,
    },
    { payments: PAYMENTS, moderators: point.moderators }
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
  { stage, trouble }: { readonly stage: Stage; readonly trouble: Trouble },
  work: (service: Service) => Promise<T>
): Promise<Outcome<T>> {
  const { session, place, server } = stage;
  const { database, rooms, files } = place;
  const { client, stopped, struck } = connectionTo(database, trouble);
  const connect = () => setting.parts.connection(client);
  return inVirtualTime(session, async () => {
    const { service } = server;
    const value = await service.on({ connect, rooms, files }, () =>
      Promise.race([work(service), stopped.then(() => null)])
    );
    if (struck() && trouble.kind === 'worker stops')
      server.service = await startServer(setting, session, place);
    return { value, struck: struck() };
  });
}
