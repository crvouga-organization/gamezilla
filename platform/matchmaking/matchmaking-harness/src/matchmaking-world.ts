import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type {
  DevicePorts,
  MatchmakingDevice,
} from '@platform/matchmaking-shared/device';
import type { Matchmaking } from '@platform/matchmaking-shared/matchmaking';
import type { MatchmakingSchema } from '@platform/matchmaking-shared/schema';
import type {
  JoinResult,
  LeaveResult,
  UpdateFormulasResult,
} from '@platform/matchmaking-shared/types';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import type { Hono } from 'hono';
import { exampleAppSchema } from './attrs';
import { startReplica } from './boot-replica';
import type { TroubledDatabase } from './database-trouble';
import {
  createTroubledDatabase,
  onlyTheAnswerWasLost,
} from './database-trouble';
import { refreshDevices } from './devices';
import type { Seen } from './matchmaking-judge';
import { judge } from './matchmaking-judge';
import type { Known, Ledger } from './matchmaking-ledger';
import {
  noteAccepted,
  noteBegin,
  noteChange,
  noteStop,
  openLedger,
  undecidedWaits,
  waitsOf,
} from './matchmaking-ledger';
import { PEOPLE, PLACES, pairOf } from './matchmaking-people';
import { openHarnessStore } from './store';
import { storedSearches } from './stored-searches';

export type MatchmakingArgs = {
  readonly servers: number;
  readonly schema?: MatchmakingSchema;
};

export type MatchmakingParts = {
  readonly serverOf?: (server: Matchmaking, index: number) => Matchmaking;
  readonly databaseOf?: (client: SqlClient) => SqlClient;
  readonly deviceOf?: (person: string, ports: DevicePorts) => MatchmakingDevice;
};

export type MatchmakingWorld = {
  readonly ports: Session['ports'];
  readonly replicas: readonly {
    readonly id: string;
    readonly mm: Matchmaking;
  }[];
  readonly mm: Matchmaking;
  readonly db: SqlClient;
  readonly schema: MatchmakingSchema;
  readonly devices: Map<string, MatchmakingDevice>;
  readonly refs: Map<string, string>;
  readonly apps: Map<Matchmaking, Hono>;
  readonly last: {
    begin: JoinResult | null;
    leave: LeaveResult | null;
    leavePerson: string | null;
    update: UpdateFormulasResult | null;
    updatePerson: string | null;
    redelivered: number;
    offline: boolean;
    http: { status: number; body: unknown } | null;
  };
  deviceServer: Matchmaking;
  refreshedAt: number;
  readonly ledger: Ledger;
  readonly database: TroubledDatabase;
  readonly lastViews: Map<MatchmakingDevice, string>;
};

export function delegating(server: Matchmaking): Matchmaking {
  return {
    ready: () => server.ready(),
    join: (input) => server.join(input),
    joinRaw: (input) => server.joinRaw(input),
    leave: (input) => server.leave(input),
    status: (ownerId, id) => server.status(ownerId, id),
    current: (ownerId) => server.current(ownerId),
    setAvailable: (ownerId, available) =>
      server.setAvailable(ownerId, available),
    setRestriction: (one, other, restricted) =>
      server.setRestriction(one, other, restricted),
    canPair: (one, other) => server.canPair(one, other),
    updateFormulas: (input, formulas) => server.updateFormulas(input, formulas),
    updateFormulasRaw: (input, change) =>
      server.updateFormulasRaw(input, change),
    app: (options) => server.app(options),
    tick: (options) => server.tick(options),
  };
}

async function askedFor<T>(
  ledger: Ledger,
  requestId: string,
  request: () => Promise<T>
): Promise<T> {
  try {
    return await request();
  } catch (error) {
    if (onlyTheAnswerWasLost(error)) noteAccepted(ledger, requestId);
    throw error;
  }
}

function overheard(
  server: Matchmaking,
  ledger: Ledger,
  now: () => number
): Matchmaking {
  return {
    ...delegating(server),
    join: async (input) => {
      const since = now();
      const answer = await askedFor(ledger, input.requestId, () =>
        server.join(input)
      );
      noteBegin(ledger, input.requestId, answer, since);
      return answer;
    },
    leave: async (input) => {
      const answer = await askedFor(ledger, input.requestId, () =>
        server.leave(input)
      );
      noteStop(ledger, input.requestId, answer);
      return answer;
    },
    updateFormulas: async (input, formulas) => {
      const answer = await askedFor(ledger, input.requestId, () =>
        server.updateFormulas(input, formulas)
      );
      noteChange(ledger, input.requestId, answer);
      return answer;
    },
    setAvailable: async (person, available) => {
      await server.setAvailable(person, available);
      ledger.availability.set(person, { available, turn: ledger.turn });
    },
    setRestriction: async (one, other, restricted) => {
      await server.setRestriction(one, other, restricted);
      const pair = pairOf(one, other);
      if (restricted) ledger.restricted.set(pair, ledger.turn);
      else if (ledger.restricted.delete(pair)) ledger.lifted.add(pair);
    },
  };
}

function handOut(
  matchmaking: MatchmakingWorld,
  deviceOf: NonNullable<MatchmakingParts['deviceOf']>
): void {
  for (const person of PEOPLE)
    for (const place of PLACES)
      matchmaking.devices.set(
        JSON.stringify([person, place]),
        deviceOf(person, { matchmaking: () => matchmaking.mm })
      );
}

export async function startMatchmaking(
  session: Session,
  { servers, schema = exampleAppSchema() }: MatchmakingArgs,
  { serverOf, databaseOf, deviceOf }: MatchmakingParts
): Promise<MatchmakingWorld> {
  assert.nonNegativeInteger(
    servers,
    'matchmaking server count must be a non-negative integer'
  );
  assert.inRange(servers, 1, 3, 'matchmaking runs on one to three servers');
  const store = await openHarnessStore('sqlite');
  session.onDispose(() => store.close());
  const database = createTroubledDatabase();
  const ledger = openLedger();
  const client = store.openClient();
  const shared = database.open(databaseOf?.(client) ?? client);
  const boots = await Promise.all(
    Array.from({ length: servers }, async (_, index) => {
      const id = `server-${String(index)}`;
      const mm = await startReplica(session.fork(id), shared, id, schema);
      return {
        id,
        mm: overheard(serverOf?.(mm, index) ?? mm, ledger, () =>
          session.ports.clock.now()
        ),
      };
    })
  );
  const mm = present(boots[0], 'first matchmaking server').mm;
  const world: MatchmakingWorld = {
    ports: session.ports,
    db: shared,
    schema,
    replicas: boots,
    mm,
    deviceServer: mm,
    devices: new Map(),
    apps: new Map(),
    refs: new Map(),
    last: {
      begin: null,
      leave: null,
      leavePerson: null,
      update: null,
      updatePerson: null,
      redelivered: 0,
      offline: false,
      http: null,
    },
    refreshedAt: session.ports.clock.now(),
    ledger,
    database,
    lastViews: new Map(),
  };
  if (deviceOf !== undefined) handOut(world, deviceOf);
  return world;
}

export function serverAt({ replicas }: MatchmakingWorld, index: number) {
  assert.positive(replicas.length, 'matchmaking runs on at least one server');
  return present(replicas[index % replicas.length], 'a matchmaking server').mm;
}

export function nextRequest({ ledger }: MatchmakingWorld): string {
  return `request-${String(ledger.asked.size + 1)}`;
}

export async function finishAct(world: MatchmakingWorld): Promise<void> {
  world.ledger.acts += 1;
  await world.database.attempt(() => refreshDevices(world));
}

function strangerTo(person: string): string {
  const people: readonly string[] = PEOPLE;
  assert.positive(people.length, 'matchmaking knows some people');
  return present(
    people[(people.indexOf(person) + 1) % people.length],
    'somebody else'
  );
}

async function takeALook(
  matchmaking: MatchmakingWorld,
  waits: readonly Known[]
): Promise<Seen> {
  const { mm } = matchmaking;
  const outcomes: Seen['outcomes'] = new Map(
    await Promise.all(
      waits.map(
        async ({ wait: { id, person } }) =>
          [id, await mm.status(person, id)] as const
      )
    )
  );
  const shownToStrangers: Seen['outcomes'] = new Map(
    await Promise.all(
      waits.map(
        async ({ wait: { id, person } }) =>
          [id, await mm.status(strangerTo(person), id)] as const
      )
    )
  );
  const people = new Set<string>(PEOPLE);
  for (const { wait } of matchmaking.ledger.waits.values())
    people.add(wait.person);
  const current: Seen['current'] = new Map(
    await Promise.all(
      [...people].map(
        async (person) => [person, await mm.current(person)] as const
      )
    )
  );
  const stored = await storedSearches(matchmaking);
  return {
    at: matchmaking.ports.clock.now(),
    outcomes,
    shownToStrangers,
    current,
    storedOpen: stored.flatMap(({ search_id: id, owner_id: person, ended }) =>
      id === null || ended ? [] : [{ id, person }]
    ),
  };
}

const RECENT = 2;

export async function lookAtRecentWaits(
  world: MatchmakingWorld
): Promise<void> {
  if (world.refreshedAt !== world.ports.clock.now()) {
    await refreshDevices(world);
    world.refreshedAt = world.ports.clock.now();
    world.ledger.acts += 1;
  }
  if (world.ledger.acts === 0) return;
  const people = new Set(
    [...world.ledger.waits.values()].map(({ wait }) => wait.person)
  );
  const recent = [...people].flatMap((person) =>
    waitsOf(world.ledger, person).slice(-RECENT)
  );
  const looked = new Set([...undecidedWaits(world.ledger), ...recent]);
  judge(world.ledger, await takeALook(world, [...looked]));
}

export async function lookAtEveryWait(world: MatchmakingWorld): Promise<void> {
  judge(world.ledger, await takeALook(world, [...world.ledger.waits.values()]));
}
