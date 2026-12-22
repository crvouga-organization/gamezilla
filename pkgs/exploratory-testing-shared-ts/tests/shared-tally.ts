import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { defineProperty } from '@pkgs/harness-root-shared-ts/define-property';
import { defineRuntime } from '@pkgs/harness-root-shared-ts/define-runtime';
import { defineSystem } from '@pkgs/harness-root-shared-ts/define-system';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { virtualTimeRuntime } from '@pkgs/harness-root-shared-ts/virtual-time-runtime';

export const DEFECTS = [
  'counts-duplicates',
  'wrong-sum',
  'forgets-acknowledged',
  'lets-guests-add',
  'leaks-timer',
  'never-retries',
  'forgets-receipts-on-restart',
  'shows-older-total',
  'loses-concurrent-add',
  'crashes-at-ten',
] as const;
export type Defect = (typeof DEFECTS)[number];

type Add = {
  readonly id: string;
  readonly by: number;
  readonly person: string;
};

type Server = {
  log: Add[];
  durable: Add[];
  total: number;
  announced: number;
  readonly receipts: Set<string>;
};

type Phone = {
  readonly person: string;
  readonly unsent: Map<string, Add>;
  readonly acknowledged: Set<string>;
  readonly retries: Map<string, unknown>;
  shown: number;
  heard: number;
  sent: number;
  here: boolean;
};

export type Tally = {
  readonly session: Session;
  readonly defect: Defect | null;
  readonly server: Server;
  readonly phones: ReadonlyMap<string, Phone>;
};

const MEMBERS = ['ann', 'bob'] as const;
const GUEST = 'guest';
const RETRY_MS = 400;
const SAVE_MS = 3;

export function announce({ session, server, phones }: Tally): void {
  server.announced += 1;
  for (const person of phones.keys())
    session.network.send('server', person, {
      kind: 'total',
      total: server.total,
      at: server.announced,
    });
}

function record(tally: Tally, add: Add, total: number): void {
  const { server, defect, session } = tally;
  server.log.push(add);
  server.total =
    total + (defect === 'wrong-sum' && add.by === 3 ? add.by + 1 : add.by);
  server.receipts.add(add.id);
  if (defect === 'crashes-at-ten' && server.total >= 10)
    throw new RangeError('the tally has no second digit');
  const save = (): void => {
    server.durable = [...server.log];
  };
  if (defect === 'forgets-acknowledged')
    session.ports.timers.setTimeout(save, SAVE_MS);
  else save();
}

function acknowledge({ session }: Tally, { id, person }: Add): void {
  session.network.send('server', person, { kind: 'ack', id });
}

function accept(tally: Tally, add: Add): void {
  const { server, defect, session } = tally;
  const known = server.receipts.has(add.id);
  if (known && defect !== 'counts-duplicates') {
    acknowledge(tally, add);
    return;
  }
  if (add.person === GUEST && defect !== 'lets-guests-add') return;
  if (defect !== 'loses-concurrent-add') {
    record(tally, add, server.total);
    acknowledge(tally, add);
    announce(tally);
    return;
  }
  const read = server.total;
  session.ports.timers.setTimeout(() => {
    record(tally, add, read);
    acknowledge(tally, add);
    announce(tally);
  }, 1);
}

function stopRetrying({ session }: Tally, phone: Phone, id: string): void {
  session.ports.timers.clearInterval(phone.retries.get(id));
  phone.retries.delete(id);
}

function sendUntilAcknowledged(tally: Tally, phone: Phone, add: Add): void {
  const { session, defect } = tally;
  const transmit = (): void =>
    session.network.send(phone.person, 'server', add);
  transmit();
  if (defect === 'never-retries') return;
  phone.retries.set(
    add.id,
    session.ports.timers.setInterval(transmit, RETRY_MS)
  );
}

type Reply =
  | { readonly kind: 'ack'; readonly id: string }
  | { readonly kind: 'total'; readonly total: number; readonly at: number };

function isAdd(message: unknown): message is Add {
  return typeof message === 'object' && message !== null && 'by' in message;
}

function isReply(message: unknown): message is Reply {
  return typeof message === 'object' && message !== null && 'kind' in message;
}

function hear(tally: Tally, phone: Phone, reply: Reply): void {
  if (reply.kind === 'ack') {
    phone.unsent.delete(reply.id);
    phone.acknowledged.add(reply.id);
    stopRetrying(tally, phone, reply.id);
    return;
  }
  if (reply.at < phone.heard && tally.defect !== 'shows-older-total') return;
  phone.heard = reply.at;
  phone.shown = reply.total;
}

function openTally(session: Session, defect: Defect | null): Tally {
  const tally: Tally = {
    session,
    defect,
    server: {
      log: [],
      durable: [],
      total: 0,
      announced: 0,
      receipts: new Set(),
    },
    phones: new Map(
      [...MEMBERS, GUEST].map((person) => [
        person,
        {
          person,
          unsent: new Map(),
          acknowledged: new Set(),
          retries: new Map(),
          shown: 0,
          heard: 0,
          sent: 0,
          here: true,
        },
      ])
    ),
  };
  session.network.register('server', (message) => {
    if (isAdd(message)) accept(tally, message);
  });
  for (const phone of tally.phones.values())
    session.network.register(phone.person, (message) => {
      if (isReply(message)) hear(tally, phone, message);
    });
  return tally;
}

function present({ phones }: Tally): readonly string[] {
  return [...phones.values()].flatMap(({ person, here }) =>
    here ? [person] : []
  );
}

export const add = defineAction<Tally, [string, number]>({
  name: 'add',
  enabled: (tally) => present(tally).length > 0,
  weight: 4,
  sample: (tally) => (rng) => {
    const people = present(tally);
    return [
      people[Math.floor(rng.next() * people.length)] ?? 'ann',
      1 + Math.floor(rng.next() * 3),
    ];
  },
  act: (tally, person, by) => {
    const phone = tally.phones.get(person);
    if (phone === undefined || !phone.here) return;
    phone.sent += 1;
    const command = { id: `${person}-${String(phone.sent)}`, by, person };
    if (person !== GUEST) phone.unsent.set(command.id, command);
    if (person === GUEST) tally.session.network.send(person, 'server', command);
    else sendUntilAcknowledged(tally, phone, command);
  },
});

export const leave = defineAction<Tally, [string]>({
  name: 'leave',
  enabled: (tally) => present(tally).length > 1,
  weight: 0.3,
  sample: (tally) => (rng) => {
    const people = present(tally);
    return [people[Math.floor(rng.next() * people.length)] ?? 'ann'];
  },
  act: (tally, person) => {
    const phone = tally.phones.get(person);
    if (phone === undefined) return;
    phone.here = false;
    if (tally.defect === 'leaks-timer') return;
    for (const id of [...phone.retries.keys()]) stopRetrying(tally, phone, id);
    phone.unsent.clear();
  },
});

export const restartServer = defineAction<Tally>({
  name: 'restartServer',
  weight: 0.5,
  act: ({ server, defect }) => {
    server.log = [...server.durable];
    server.total = server.log.reduce((sum, { by }) => sum + by, 0);
    server.receipts.clear();
    if (defect === 'forgets-receipts-on-restart') return;
    for (const { id } of server.log) server.receipts.add(id);
  },
});

const neverGoesBack = defineProperty({
  name: 'neverGoesBack',
  setup: () => new Map<string, number>(),
  check: ({ server, phones }: Tally, before: Map<string, number>) => {
    const now = new Map<string, number>();
    for (const { person, shown } of phones.values()) {
      if (shown < (before.get(person) ?? 0) && shown < server.total)
        throw new Error('a phone went back to an older total');
      now.set(person, shown);
    }
    return now;
  },
});

export const tallySystem = (defect: Defect | null) =>
  defineSystem<Tally>({
    name: 'shared-tally',
    create: (session) => openTally(session, defect),
    observe: ({ server, phones }) => ({
      total: server.total,
      log: server.log.map(({ id }) => id),
      shown: [...phones.values()].map(({ shown }) => shown),
    }),
    runtimes: [
      defineRuntime({
        name: 'virtual',
        default: true,
        create: () => virtualTimeRuntime(),
      }),
    ],
    actions: [add, leave, restartServer],
    properties: [neverGoesBack],
  });
