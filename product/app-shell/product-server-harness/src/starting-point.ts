import { createHash } from 'node:crypto';
import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { StartRange } from '@platform/deterministic-scenario-shared/target';
import { openHub } from '@platform/device-model-harness/live-hub';
import sql from '@platform/sql-shared/sql';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { virtualTimeRuntime } from '@platform/test-runtime-shared/virtual-time-runtime';
import { migrateHarnessPostgres } from '@product/app-shell-server/migrate-harness-postgres';
import { APP } from '@product/app-shell-shared/app-subs';
import {
  connectionTo,
  write,
} from '@product/command-contents-harness/connection';
import type {
  Contents,
  Database,
  Image,
} from '@product/command-contents-harness/database';
import {
  columnsOf,
  contentsOf,
  emptyDatabase,
  rowsOf,
} from '@product/command-contents-harness/database';
import {
  hearLists,
  numbersIn,
} from '@product/command-contents-harness/numbered-lists';
import type { Device } from '@product/command-contents-harness/people';
import {
  GUESTS,
  MEMBERS,
  MODERATOR,
  NOBODY,
  READERS,
  SECOND_DEVICE,
} from '@product/command-contents-harness/people';
import type {
  Answer,
  PhoneImage,
} from '@product/command-contents-harness/phones';
import {
  catchUp,
  imageOfPhone,
  openPhone,
  putAway,
} from '@product/command-contents-harness/phones';
import { inVirtualTime } from './in-virtual-time';
import type { Service, Storage } from './product-server';
import { AUTH_SECRET, openService } from './product-server';
import type { KnownValues } from './recipes';
import { createKnownValues, markOf } from './recipes';
import { post, saving, tokenOf, uploadsOf } from './requests';
import type { RoomImage } from './rooms';
import { openRooms } from './rooms';
import type { Desk } from './starting-content';
import {
  addStartingContent,
  FORMER,
  PREPARED_BEFORE_MS,
} from './starting-content';
import type { Files, Payments } from './surroundings';
import { onThePhone, paymentsWithOneSubscription } from './surroundings';

export const START_MS = 1_700_000_000_000;
export const FIRST_SIGN_IN_MS = START_MS - PREPARED_BEFORE_MS;
export const SESSION_LASTS_MS = 90 * 86_400_000;
const SUBSCRIPTION_LASTS_MS = 20 * 86_400_000;
const LONGEST_SCENARIO_MS = 4 * 86_400_000;
const ROUNDS_AFTER_MS = [0, 15_000, 15_000] as const;

export const WHILE_SIGNED_IN: StartRange = {
  firstMs: START_MS,
  lastMs: FIRST_SIGN_IN_MS + SESSION_LASTS_MS - LONGEST_SCENARIO_MS,
  mostly: 'soon',
};

export const PAYMENTS: Payments = paymentsWithOneSubscription(
  START_MS + SUBSCRIPTION_LASTS_MS
);

export type StartingPoint = {
  readonly image: Image;
  readonly rooms: RoomImage;
  readonly files: Files;
  readonly contents: Contents;
  readonly known: KnownValues;
  readonly devices: readonly Device[];
  readonly moderators: readonly string[];
  readonly typed: ReadonlyMap<string, readonly string[]>;
  readonly phones: ReadonlyMap<string, PhoneImage>;
};

export const DEVICE_DETAILS = {
  platform: 'web',
  os_name: 'linux',
  os_version: '1',
  device_model_name: 'browser',
  device_brand: null,
  device_name: null,
  app_version: '1.0',
  app_build_number: '1',
  user_agent: 'browser',
};

const personOf = (device: string): string =>
  present(device.split('-')[0], 'the owner of a device');

const emailOf = (person: string): string => `${markOf(person)}@example.test`;

function tokenHash(token: string): string {
  return createHash('sha256').update(`${AUTH_SECRET}\0${token}`).digest('hex');
}

export function signIn(
  database: Database,
  now: number,
  who: {
    readonly person: string;
    readonly session: number;
    readonly id: string;
  }
): Promise<void> {
  const { person, session, id } = who;
  const time = new Date(now).toISOString();
  const end = new Date(now + SESSION_LASTS_MS).toISOString();
  const hash = tokenHash(tokenOf(person, session));
  return write(
    database,
    sql`INSERT INTO idp_sessions
      (id, created_at, updated_at, user_id, token_hash, expires_at)
      VALUES (${id}, ${time}, ${time}, ${`identity-of-${person}`}, ${hash}, ${end})`
  );
}

function memberIn({ status, text }: Answer): string {
  assert.ok(status === 200, `nobody is known to the server: ${text}`);
  const answer: unknown = JSON.parse(text);
  assert.ok(
    typeof answer === 'object' && answer !== null && 'accountId' in answer,
    'the server names the account'
  );
  return String(answer.accountId);
}

type Office = {
  readonly session: Session;
  readonly database: Database;
  readonly service: Service;
};

const askIn = (
  { session, service }: Office,
  request: Request
): Promise<Answer> => inVirtualTime(session, () => service.ask(request));

async function registerDevices(office: Office): Promise<readonly Device[]> {
  const { session, database } = office;
  const { createId, clock } = session.ports;
  const devices: Device[] = [];
  for (const person of [FORMER, ...MEMBERS]) {
    const time = new Date(clock.now()).toISOString();
    await write(
      database,
      sql`INSERT INTO idp_users (id, created_at, updated_at, email, name)
        VALUES (${`identity-of-${person}`}, ${time}, ${time}, ${emailOf(person)}, ${person})`
    );
    await signIn(database, clock.now(), { person, session: 0, id: createId() });
  }
  for (const name of [FORMER, ...MEMBERS, SECOND_DEVICE]) {
    const sender = { id: createId(), token: tokenOf(personOf(name), 0) };
    const answer = await askIn(
      office,
      post('/identity/refresh', sender, { device: DEVICE_DETAILS })
    );
    devices.push({
      name,
      person: personOf(name),
      id: sender.id,
      member: memberIn(answer),
      hasAccount: true,
    });
  }
  for (const name of GUESTS) {
    const sender = { id: createId(), token: null };
    const answer = await askIn(
      office,
      post('/identity/anon/ensure', sender, {})
    );
    devices.push({
      name,
      person: name,
      id: sender.id,
      member: memberIn(answer),
      hasAccount: false,
    });
  }
  const nobody = createId();
  return [
    ...devices,
    {
      name: NOBODY,
      person: NOBODY,
      id: nobody,
      member: nobody,
      hasAccount: false,
    },
  ];
}

function deviceNamed(devices: readonly Device[], name: string): Device {
  return present(
    devices.find((device) => device.name === name),
    `a device named ${name}`
  );
}

export function textsTypedIn(args: string, person: string): readonly string[] {
  const mark = markOf(person);
  const texts: string[] = [];
  JSON.parse(args, (_key, value: unknown) => {
    if (typeof value === 'string' && value.includes(mark)) texts.push(value);
    return value;
  });
  return texts;
}

type StaffedOffice = Office & {
  readonly devices: readonly Device[];
  readonly typed: Map<string, readonly string[]>;
};

const senderOf = ({ id, hasAccount, person }: Device) => ({
  id,
  token: hasAccount ? tokenOf(person, 0) : null,
});

function sendingFrom(office: StaffedOffice): Desk['send'] {
  const { session, devices, typed } = office;
  const { createId, clock } = session.ports;
  const sent = { count: 0 };
  return async (name, command, recipe) => {
    sent.count += 1;
    const args = JSON.stringify(recipe);
    const envelope = {
      id: createId(),
      name: command,
      args,
      clientId: `app-on-${name}`,
      seq: sent.count,
      createdAt: new Date(clock.now()).toISOString(),
      originTraceparent: null,
    };
    const { status, text } = await askIn(
      office,
      saving(senderOf(deviceNamed(devices, name)), [envelope])
    );
    assert.ok(
      status === 200 && text.includes('"status":"applied"'),
      `the starting point needs ${command} by ${name}: ${text}`
    );
    const person = personOf(name);
    typed.set(person, [
      ...(typed.get(person) ?? []),
      ...textsTypedIn(args, person),
    ]);
  };
}

function uploadingFrom(office: StaffedOffice): Desk['upload'] {
  const { session, devices } = office;
  return async (name, content) => {
    const sender = senderOf(deviceNamed(devices, name));
    const bytes = new TextEncoder().encode(content);
    const id = session.ports.createId();
    for (const request of uploadsOf(sender, id, bytes)) {
      const { status, text } = await askIn(office, request);
      assert.ok(status === 200, `the upload is not taken: ${text}`);
    }
  };
}

function deskIn(office: StaffedOffice): Desk {
  const { session, database, service, devices } = office;
  const { createId, clock } = session.ports;
  return {
    send: sendingFrom(office),
    upload: uploadingFrom(office),
    background: async () => {
      for (const waitMs of ROUNDS_AFTER_MS) {
        await session.advanceTime(waitMs);
        await inVirtualTime(session, () => service.background());
      }
    },
    wait: (ms) => session.advanceTime(ms),
    write: (statement) => write(database, statement),
    find: (table, isIt) =>
      present([...rowsOf(database, table).values()].find(isIt), table),
    id: createId,
    memberOf: (person) => deviceNamed(devices, person).member,
    deviceOf: (name) => deviceNamed(devices, name).id,
    isoIn: (ms) => new Date(clock.now() + ms).toISOString(),
  };
}

const FINISHED_BUSINESS = [
  sql`DELETE FROM sync_engine_mutations_applied`,
  sql`DELETE FROM sync_engine_observability_events`,
  sql`DELETE FROM outbox_deliveries AS d WHERE d.processed_at IS NOT NULL`,
  sql`DELETE FROM outbox_events AS e WHERE e.id NOT LIKE 'recurring:%'
    AND e.id NOT IN (SELECT d.event_id FROM outbox_deliveries AS d)`,
] as const;

async function phonesIn(
  office: StaffedOffice
): Promise<ReadonlyMap<string, PhoneImage>> {
  const { session, database, devices } = office;
  const app = onThePhone(APP);
  const images = new Map<string, PhoneImage>();
  for (const name of READERS) {
    const device = deviceNamed(devices, name);
    const phone = await openPhone(app);
    const ask = (queries: JsonValue) =>
      askIn(office, post('/query', senderOf(device), queries));
    const { status, text } = await catchUp(phone, device, {
      now: () => session.ports.clock.now(),
      ask,
    });
    assert.ok(status === 200, `the lists of ${name} are not read: ${text}`);
    const { heard } = await hearLists({
      app,
      db: phone.inFull.db,
      actorId: device.member,
      heard: phone.heard,
      ask,
      numberOf: numbersIn(database),
    });
    images.set(name, imageOfPhone({ ...phone, heard }));
    await putAway(phone);
  }
  return images;
}

async function prepareStartingPoint(): Promise<StartingPoint> {
  await import('@product/game-matchmaking-shared/match-audience');
  const session = await virtualTimeRuntime({
    startTime: FIRST_SIGN_IN_MS,
  }).open('starting-point');
  const now = () => session.ports.clock.now();
  const database = await emptyDatabase(migrateHarnessPostgres, now);
  const rooms = openRooms(session, new Map());
  const files: Files = new Map();
  const storage: Storage = {
    connect: () => connectionTo(database),
    hub: openHub(session),
    rooms,
    files,
  };
  const serviceFor = (moderators: readonly string[]): Promise<Service> =>
    openService(session, storage, { app: APP, payments: PAYMENTS, moderators });
  const devices = await registerDevices({
    session,
    database,
    service: await serviceFor([]),
  });
  const moderators = [deviceNamed(devices, MODERATOR).member];
  const service = await serviceFor(moderators);
  const typed = new Map<string, readonly string[]>();
  await addStartingContent(
    deskIn({ session, database, service, devices, typed })
  );
  for (const statement of FINISHED_BUSINESS) await write(database, statement);
  const columns = columnsOf(database);
  const phones = await phonesIn({ session, database, service, devices, typed });
  const point = {
    image: database.snapshot(),
    rooms: rooms.image(),
    files,
    contents: contentsOf(database, columns.keys()),
    known: createKnownValues(columns),
    devices: devices.filter(({ person }) => person !== FORMER),
    moderators,
    typed,
    phones,
  };
  rooms.close();
  await session.dispose();
  return point;
}

const prepared: { pending: Promise<StartingPoint> | null } = { pending: null };

export function startingPoint(): Promise<StartingPoint> {
  prepared.pending ??= prepareStartingPoint();
  return prepared.pending;
}
