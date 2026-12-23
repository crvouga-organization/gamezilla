import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { asSeededRng } from '@pkgs/harness-root-shared-ts/rng';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import { exampleAppSchema } from '@pkgs/matchmaking-root-harness-ts/attrs';
import { refreshDevices } from '@pkgs/matchmaking-root-harness-ts/devices';
import type { MatchmakingHarness } from '@pkgs/matchmaking-root-harness-ts/facade';
import { buildMatchmakingHarness } from '@pkgs/matchmaking-root-harness-ts/facade';
import {
  startReplica,
  startStore,
} from '@pkgs/matchmaking-root-harness-ts/node-kinds';
import { storedSearches } from '@pkgs/matchmaking-root-harness-ts/stored-searches';
import type {
  DevicePorts,
  MatchmakingDevice,
} from '@pkgs/matchmaking-root-shared-ts/device';
import type { Matchmaking } from '@pkgs/matchmaking-root-shared-ts/matchmaking';
import type { SqlClient } from '@pkgs/sql-client-root-shared-ts/interface';
import type { TroubledDatabase } from './database-trouble';
import {
  createTroubledDatabase,
  onlyTheAnswerWasLost,
} from './database-trouble';
import type { Seen } from './matchmaking-judge';
import { judge } from './matchmaking-judge';
import type { Asked, Known, Ledger } from './matchmaking-ledger';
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

export type MatchmakingArgs = { readonly servers: number };

export type MatchmakingParts = {
  readonly serverOf?: (server: Matchmaking, index: number) => Matchmaking;
  readonly databaseOf?: (client: SqlClient) => SqlClient;
  readonly deviceOf?: (person: string, ports: DevicePorts) => MatchmakingDevice;
};

export type MatchmakingWorld = {
  readonly matchmaking: MatchmakingHarness;
  readonly ledger: Ledger;
  readonly database: TroubledDatabase;
  readonly lastViews: Map<string, string>;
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
  matchmaking: MatchmakingHarness,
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
  { servers }: MatchmakingArgs,
  { serverOf, databaseOf, deviceOf }: MatchmakingParts
): Promise<MatchmakingWorld> {
  assert.inRange(servers, 1, 3, 'matchmaking runs on one to three servers');
  const { store } = await startStore(session.fork('store'), 'sqlite');
  session.onDispose(() => store.close());
  const database = createTroubledDatabase();
  const ledger = openLedger();
  const client = store.openClient();
  const shared = database.open(databaseOf?.(client) ?? client);
  const troubled = { ...store, openClient: () => shared };
  const config = { schema: exampleAppSchema(), radius: undefined, tuning: {} };
  const boots = await Promise.all(
    Array.from({ length: servers }, async (_, index) => {
      const id = `server-${String(index)}`;
      const { mm } = await startReplica(session.fork(id), troubled, id, config);
      return {
        id,
        mm: overheard(serverOf?.(mm, index) ?? mm, ledger, () =>
          session.ports.clock.now()
        ),
      };
    })
  );
  const matchmaking = buildMatchmakingHarness({
    session,
    store: troubled,
    boots,
    config,
    rng: asSeededRng(session.ports.rng),
  });
  if (deviceOf !== undefined) handOut(matchmaking, deviceOf);
  return {
    matchmaking,
    ledger,
    database,
    lastViews: new Map(),
  };
}

export function serverAt(
  { matchmaking: { replicas } }: MatchmakingWorld,
  index: number
) {
  const servers = [...replicas.values()];
  assert.positive(servers.length, 'matchmaking runs on at least one server');
  return present(servers[index % servers.length], 'a matchmaking server');
}

export function nextRequest({ ledger }: MatchmakingWorld): string {
  return `request-${String(ledger.asked.size + 1)}`;
}

export function answeredAt(
  { asked, answers }: Ledger,
  back: number
): readonly [string, Asked] | undefined {
  const requestId = [...answers.keys()].at(-1 - back);
  const request = requestId === undefined ? undefined : asked.get(requestId);
  return requestId === undefined || request === undefined
    ? undefined
    : [requestId, request];
}

export async function finishAct(world: MatchmakingWorld): Promise<void> {
  world.ledger.acts += 1;
  await world.database.attempt(() => refreshDevices(world.matchmaking));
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
  { matchmaking }: MatchmakingWorld,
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
  const current: Seen['current'] = new Map(
    await Promise.all(
      PEOPLE.map(async (person) => [person, await mm.current(person)] as const)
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
  if (world.ledger.acts === 0) return;
  const recent = PEOPLE.flatMap((person) =>
    waitsOf(world.ledger, person).slice(-RECENT)
  );
  const looked = new Set([...undecidedWaits(world.ledger), ...recent]);
  judge(world.ledger, await takeALook(world, [...looked]));
}

export async function lookAtEveryWait(world: MatchmakingWorld): Promise<void> {
  judge(world.ledger, await takeALook(world, [...world.ledger.waits.values()]));
}
