import { APP_ACCOUNT_PRIVACY } from '@product/app-shell-server/app-sub-servers-core';
import {
  connectionTo,
  NO_TROUBLE,
} from '@product/command-contents-harness/connection';
import type {
  Contents,
  Trace,
} from '@product/command-contents-harness/database';
import { contentsOf, plain } from '@product/command-contents-harness/database';
import type { Device } from '@product/command-contents-harness/people';
import { mutationEnvFor } from '@product/permissions-shared/world';
import { inVirtualTime } from '@product/product-server-harness/in-virtual-time';
import { APPLIED } from '@product/product-server-harness/product-server';
import { markOf } from '@product/product-server-harness/recipes';
import { LEAVING } from '@product/product-server-harness/rights';
import type { RoomImage } from '@product/product-server-harness/rooms';
import { roomServiceOver } from '@product/product-server-harness/rooms';
import type { Parts, Stage } from '@product/product-server-harness/stage';
import {
  nowOn,
  openPlace,
  reread,
} from '@product/product-server-harness/stage';
import {
  signIn,
  textsTypedIn,
} from '@product/product-server-harness/starting-point';
import { textsOf } from '@product/product-server-harness/surroundings';
import type { Breach } from './cases';
import type { Asked } from './envelopes';
import { envelopeFor } from './envelopes';
import type { Moment } from './moments';
import { sendQuietly, workInBackground } from './moments';
import type { World } from './world';
import { deviceNamed, signInOf } from './world';

export type Farewell = {
  readonly person: string;
  readonly refused: string | null;
  readonly exported: string | null;
  readonly written: readonly Trace[];
  readonly remains: readonly Trace[];
};

const SECOND_MS = 1_000;
const DAY_MS = 86_400_000;
const EXPORT_IS_READY_AFTER_MS = [2 * SECOND_MS, 15 * SECOND_MS] as const;
const ERASED_AFTER_MS = [
  15 * SECOND_MS,
  28 * DAY_MS,
  DAY_MS,
  DAY_MS,
  15 * SECOND_MS,
  DAY_MS,
] as const;

export async function signInAt(
  world: World,
  person: string,
  atMs: number
): Promise<void> {
  const { stage, signIns, memory } = world;
  const { database, written } = stage.place;
  const session = (signIns.get(person)?.session ?? 0) + 1;
  signIns.set(person, { session, atMs });
  await signIn(database, atMs, {
    person,
    session,
    id: stage.session.ports.createId(),
  });
  written.add('idp_sessions');
  memory.contents = reread(stage.place, memory.contents);
}

type Copies = ReadonlyMap<string, string>;

function copiesFor(
  { connection }: Parts,
  { session, place }: Pick<Stage, 'session' | 'place'>,
  member: string
): Promise<Copies> {
  const { clock } = session.ports;
  const client = connection(connectionTo(place.database));
  const rooms = roomServiceOver(() => place.rooms);
  const env = {
    ...mutationEnvFor('account without a subscription', clock.now()),
    actorId: member,
    accountId: member,
    deviceId: '',
  };
  return inVirtualTime(session, async () => {
    const copies = new Map<string, string>();
    for (const { name, snapshot } of APP_ACCOUNT_PRIVACY)
      copies.set(name, plain(await snapshot({ tx: client, env }, rooms)));
    return copies;
  });
}

const firstCopies = new WeakMap<Parts, Map<string, Promise<Copies>>>();

function copiesAtFirst(
  { parts, point, stage }: World,
  member: string
): Promise<Copies> {
  const known = firstCopies.get(parts) ?? new Map<string, Promise<Copies>>();
  firstCopies.set(parts, known);
  const { session } = stage;
  const { image, rooms, files } = point;
  const copies =
    known.get(member) ??
    copiesFor(
      parts,
      {
        session,
        place: openPlace(session, { database: image, rooms, files }),
      },
      member
    );
  known.set(member, copies);
  return copies;
}

export async function dataThatChanged(world: World): Promise<readonly Trace[]> {
  const { parts, point, stage, touched } = world;
  const bystanders = new Map(
    point.devices
      .filter(({ person, hasAccount }) => hasAccount && !touched.has(person))
      .map(({ person, member }) => [person, member])
  );
  const altered: Trace[] = [];
  for (const [person, member] of bystanders) {
    const before = await copiesAtFirst(world, member);
    const after = await copiesFor(parts, stage, member);
    for (const [name, copy] of after)
      if (before.get(name) !== copy)
        altered.push({
          place: name,
          text: `${person} now has ${copy} instead of ${String(before.get(name))}`,
        });
  }
  return altered;
}

async function passTime(world: World, waits: readonly number[]): Promise<void> {
  for (const waitMs of waits) {
    await world.stage.session.advanceTime(waitMs);
    await workInBackground(world, NO_TROUBLE);
  }
}

const TRANSPORT = /^(outbox_|sync_engine_(?!operation))/;

function rowsThatName(contents: Contents, mark: string): readonly Trace[] {
  return [...contents].flatMap(([table, rows]) =>
    [...rows.values()].flatMap((row) =>
      Object.entries(row).flatMap(([column, value]) => {
        const text = plain(value);
        return text.includes(mark)
          ? [{ place: `${table}.${column}`, text }]
          : [];
      })
    )
  );
}

function roomsThatName(rooms: RoomImage, mark: string): readonly Trace[] {
  return [...rooms].flatMap(([topic, room]) => {
    const text = JSON.stringify(room);
    return text.includes(mark) ? [{ place: `room ${topic}`, text }] : [];
  });
}

type Sent = {
  readonly by: string;
  readonly args: string;
  readonly isPersonal: boolean;
};

function rememberedIn({ reactions }: Moment): readonly Sent[] {
  return reactions.flatMap(({ delivery, verdicts }) => {
    const { device, envelopes, isModified } = delivery;
    return envelopes
      .filter(({ id }) => isModified || verdicts.get(id)?.status === APPLIED)
      .map(({ args }) => ({
        by: device.person,
        args,
        isPersonal: !isModified,
      }));
  });
}

const escaped = (text: string): string => JSON.stringify(text).slice(1, -1);

function waysToWrite(text: string): readonly string[] {
  const once = escaped(text);
  return [escaped(once), once, text];
}

const holds = (whole: string, text: string): boolean =>
  waysToWrite(text).some((written) => whole.includes(written));

async function ask(
  world: World,
  device: Device,
  asked: Asked
): Promise<string | null> {
  await signInAt(world, device.person, nowOn(world.stage));
  const { answer, verdicts } = await sendQuietly(world, {
    device,
    signIn: signInOf(world, device),
    envelopes: [envelopeFor(world, device, asked)],
    isModified: false,
  });
  const [verdict] = verdicts.values();
  return verdict?.status === APPLIED ? null : answer.text;
}

function textsWrittenBy(
  { point, moments }: World,
  person: string
): { readonly own: ReadonlySet<string>; readonly borrowed: readonly string[] } {
  const sent = moments.flatMap(rememberedIn);
  const isOwn = ({ by, isPersonal }: Sent): boolean =>
    by === person && isPersonal;
  const textsOfAll = (among: readonly Sent[]): readonly string[] =>
    among.flatMap(({ args }) => textsTypedIn(args, person));
  return {
    own: new Set([
      ...(point.typed.get(person) ?? []),
      ...textsOfAll(sent.filter(isOwn)),
    ]),
    borrowed: textsOfAll(sent.filter((one) => !isOwn(one))),
  };
}

type Copy = Pick<Farewell, 'exported' | 'written'>;

const NOTHING_COPIED: Copy = { exported: null, written: [] };

async function copyOfEverything(
  world: World,
  device: Device,
  own: ReadonlySet<string>
): Promise<Copy> {
  const { place } = world.stage;
  await ask(world, device, { name: 'requestPersonalDataExport', recipe: {} });
  await passTime(world, EXPORT_IS_READY_AFTER_MS);
  const privacy = contentsOf(place.database, ['profile_account_privacy']).get(
    'profile_account_privacy'
  );
  const exportRow = [...(privacy?.values() ?? [])].find(
    (row) =>
      row['owner_id'] === device.member &&
      row['export_status'] === 'Ready' &&
      typeof row['export_detail'] === 'string'
  );
  const stored = rowsThatName(
    contentsOf(place.database, world.memory.contents.keys()),
    markOf(device.person)
  ).filter(({ place: where }) => !TRANSPORT.test(where));
  return {
    exported:
      typeof exportRow?.['export_detail'] === 'string'
        ? exportRow['export_detail']
        : null,
    written: [...own].flatMap((text) =>
      stored
        .filter((trace) => holds(trace.text, text))
        .slice(0, 1)
        .map(({ place: where }) => ({ place: where, text }))
    ),
  };
}

export async function sayFarewell(
  world: World,
  person: string
): Promise<Farewell> {
  const device = deviceNamed(world, person);
  const { stage, memory, gone } = world;
  const { place } = stage;
  const mark = markOf(person);
  const { own, borrowed } = textsWrittenBy(world, person);
  const hasLeft = gone.has(person);
  const copy = hasLeft
    ? NOTHING_COPIED
    : await copyOfEverything(world, device, own);
  const refused = hasLeft
    ? null
    : await ask(world, device, {
        name: LEAVING,
        recipe: { confirmed: true },
      });
  if (refused === null) await passTime(world, ERASED_AFTER_MS);
  const remains = [
    ...rowsThatName(contentsOf(place.database, memory.contents.keys()), mark),
    ...roomsThatName(place.rooms.image(), mark),
    ...textsOf(place.files).map((text) => ({ place: 'file', text })),
  ].filter(({ text }) =>
    borrowed
      .flatMap(waysToWrite)
      .reduce((left, other) => left.replaceAll(other, ''), text)
      .includes(mark)
  );
  return { person, refused, ...copy, remains };
}

const LONGEST_TRACE = 120;

const WITHIN_ITS_TABLE_OR_ROOM = /[.:/].*$/;

const everyPlace = (traces: readonly Trace[]): string =>
  [
    ...new Set(
      traces.map(({ place }) => place.replace(WITHIN_ITS_TABLE_OR_ROOM, ''))
    ),
  ]
    .sort()
    .join(', ');

const shownIn = (traces: readonly Trace[]): string =>
  traces
    .map(({ place, text }) => `${place}: ${text.slice(0, LONGEST_TRACE)}`)
    .join('; ');

export function lostFromTheCopy({
  person,
  exported,
  written,
}: Farewell): Breach {
  const lost = written.filter(({ text }) => !holds(exported ?? '', text));
  if (lost.length === 0) return null;
  return {
    place: exported === null ? 'no copy was made' : everyPlace(lost),
    text: `${person} wrote ${shownIn(lost)}`,
  };
}

export function leftBehind({ person, refused, remains }: Farewell): Breach {
  if (refused !== null)
    return { place: 'the account stays', text: `${person} heard ${refused}` };
  return remains.length === 0
    ? null
    : { place: everyPlace(remains), text: `${person}: ${shownIn(remains)}` };
}
