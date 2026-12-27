import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import fc from 'fast-check';
import type { PersonDevice } from './devices';
import { deviceAt, deviceConnected } from './devices';
import { httpStatus } from './http';
import { unmatchedGroup } from './matchmaking-judge';
import type { Ledger } from './matchmaking-ledger';
import { isAvailable, openWaits } from './matchmaking-ledger';
import {
  GROUP_SIZES,
  PEOPLE,
  PLACES,
  POOLS,
  pairOf,
  RANGES,
  RATINGS,
} from './matchmaking-people';
import type { Begin, TargetWait, WaitRef } from './matchmaking-requests';
import { begin, repeatRequest, updateWait } from './matchmaking-requests';
import type { MatchmakingWorld } from './matchmaking-world';
import { finishAct, serverAt } from './matchmaking-world';

const server = fc.nat({ max: 2 });
const place = fc.constantFrom(...PLACES);
const anybody = fc.constantFrom<string>(...PEOPLE);
const mostly = <T>(usual: fc.Arbitrary<T>, rare: fc.Arbitrary<T>) =>
  fc.oneof({ weight: 5, arbitrary: usual }, { weight: 1, arbitrary: rare });

function claimForThisTurn({ claimed }: Ledger, what: string): boolean {
  if (claimed.has(what)) return false;
  claimed.add(what);
  return true;
}

function anyWait({ ledger }: MatchmakingWorld): fc.Arbitrary<WaitRef> {
  const open = openWaits(ledger).map(({ wait }) => wait.person);
  const owners = [
    ...new Set([...ledger.waits.values()].map(({ wait }) => wait.person)),
  ];
  const latest = fc.record({
    of: fc.constantFrom(...(open.length > 0 ? open : owners)),
    back: fc.constant(0),
  });
  return mostly(
    latest,
    fc.record({ of: fc.constantFrom(...owners), back: fc.nat({ max: 2 }) })
  );
}

export const wait = defineAction<MatchmakingWorld, [Begin]>({
  name: 'wait',
  weight: 5,
  sample: ({ ledger }: MatchmakingWorld) => {
    const waiting = new Set(openWaits(ledger).map(({ wait }) => wait.person));
    const free = PEOPLE.filter(
      (person) => !waiting.has(person) && isAvailable(ledger, person)
    );
    return gen(
      fc.record({
        person:
          free.length > 0 ? mostly(fc.constantFrom(...free), anybody) : anybody,
        place,
        server,
        rating: fc.constantFrom<number>(...RATINGS),
        range: fc.constantFrom<number>(...RANGES),
        pool: mostly(fc.constant(null), fc.constantFrom(...POOLS)),
        groupSize: mostly(fc.constant(2), fc.constantFrom(...GROUP_SIZES)),
      })
    );
  },
  act: begin,
});

export const stop = defineAction<MatchmakingWorld, [TargetWait]>({
  name: 'stop',
  weight: ({ ledger }: MatchmakingWorld) => (ledger.waits.size > 0 ? 1 : 0),
  sample: (world: MatchmakingWorld) =>
    gen(
      anyWait(world).chain((whose) =>
        fc.record({
          person: mostly(fc.constant(whose.of), anybody),
          place,
          server,
          whose: fc.constant(whose),
        })
      )
    ),
  act: (world: MatchmakingWorld, spec: TargetWait) => updateWait(world, spec),
});

export const changeRange = defineAction<
  MatchmakingWorld,
  [TargetWait & { readonly range: number }]
>({
  name: 'changeRange',
  weight: ({ ledger }: MatchmakingWorld) => (ledger.waits.size > 0 ? 1 : 0),
  sample: (world: MatchmakingWorld) =>
    gen(
      anyWait(world).chain((whose) =>
        fc.record({
          person: mostly(fc.constant(whose.of), anybody),
          place,
          server,
          whose: fc.constant(whose),
          range: fc.constantFrom<number>(...RANGES),
        })
      )
    ),
  act: (
    world: MatchmakingWorld,
    spec: TargetWait & { readonly range: number }
  ) => updateWait(world, spec),
});

export const requestArrivesAgain = defineAction<
  MatchmakingWorld,
  [number, number, string?]
>({
  name: 'requestArrivesAgain',
  enabled: ({ ledger }: MatchmakingWorld) => ledger.answers.size > 0,
  sample: ({ ledger }: MatchmakingWorld) =>
    gen(fc.tuple(fc.nat({ max: ledger.answers.size - 1 }), server)),
  act: repeatRequest,
});

export const setAvailable = defineAction({
  name: 'setAvailable',
  sample: ({ ledger }: MatchmakingWorld) =>
    gen(
      fc.tuple(anybody, server).map(([person, index]) => ({
        person,
        available: !isAvailable(ledger, person),
        server: index,
      }))
    ),
  act: async (
    world: MatchmakingWorld,
    {
      person,
      available,
      server: index,
    }: {
      readonly person: string;
      readonly available: boolean;
      readonly server?: number;
    }
  ) => {
    if (!claimForThisTurn(world.ledger, person)) return;
    const mm = serverAt(world, index ?? 0);
    await world.database.persist(() => mm.setAvailable(person, available));
    await finishAct(world);
  },
});

export const setRestriction = defineAction({
  name: 'setRestriction',
  sample: ({ ledger }: MatchmakingWorld) =>
    gen(
      fc
        .uniqueArray(anybody, { minLength: 2, maxLength: 2 })
        .map(([one = '', other = '']) => ({
          people: [one, other],
          restricted: !ledger.restricted.has(pairOf(one, other)),
        }))
    ),
  act: async (
    world: MatchmakingWorld,
    {
      people: [one, other],
      restricted,
    }: { readonly people: readonly string[]; readonly restricted: boolean }
  ) => {
    if (one === undefined || other === undefined || one === other) return;
    if (!claimForThisTurn(world.ledger, pairOf(one, other))) return;
    await world.database.persist(() =>
      world.mm.setRestriction(one, other, restricted)
    );
    await finishAct(world);
  },
});

export const connection = defineAction({
  name: 'connection',
  sample: (world: MatchmakingWorld) =>
    gen(
      fc.record({ person: anybody, place }).map((device) => ({
        ...device,
        connected: !deviceConnected(world, device),
      }))
    ),
  act: async (
    world: MatchmakingWorld,
    { connected, ...device }: PersonDevice & { readonly connected: boolean }
  ) => {
    const key = deviceAt(world, device);
    const shown = JSON.stringify(key.view());
    await key.setConnected(connected);
    if (connected) world.lastViews.delete(key);
    else if (!world.lastViews.has(key)) world.lastViews.set(key, shown);
    await finishAct(world);
  },
});

function likelyToPair({ ledger, ports }: MatchmakingWorld): number {
  return unmatchedGroup(ledger, ports.clock.now()) === null ? 1 : 8;
}

export const pairUp = defineAction({
  name: 'pairUp',
  weight: likelyToPair,
  sample: () => gen(fc.tuple(server)),
  act: async (world: MatchmakingWorld, index: number) => {
    await world.database.attempt(() => serverAt(world, index).tick());
    await finishAct(world);
  },
});

const pairUpEverywhere = defineAction({
  name: 'pairUpEverywhere',
  weight: (world: MatchmakingWorld) => likelyToPair(world) / 4,
  act: async (world: MatchmakingWorld) => {
    await Promise.all(
      [...world.replicas.values()].map(({ mm }) =>
        world.database.attempt(() => mm.tick())
      )
    );
    await finishAct(world);
  },
});

export const ready = defineAction({
  name: 'ready',
  pool: false,
  act: async (world: MatchmakingWorld, index: number) => {
    await serverAt(world, index).ready();
    await finishAct(world);
  },
});

const RANDOM_STATEMENTS = 12;

export const statementFails = defineAction<MatchmakingWorld, [number, number?]>(
  {
    name: 'statementFails',
    enabled: ({ database }: MatchmakingWorld) => !database.isExpected(),
    sample: () => gen(fc.tuple(fc.integer({ min: 1, max: RANDOM_STATEMENTS }))),
    act: ({ database }, at, round = 1) => {
      database.expect({ kind: 'statement-fails', at, round });
    },
  }
);

export const answerIsLost = defineAction<MatchmakingWorld, [number?, number?]>({
  name: 'answerIsLost',
  enabled: ({ database }: MatchmakingWorld) => !database.isExpected(),
  act: ({ database }, at = 1, round = 1) => {
    database.expect({ kind: 'answer-is-lost', at, round });
  },
});

const DECLARED_VALUES: Readonly<Record<string, readonly unknown[]>> = {
  person: [...PEOPLE, 'dave', 'eve'],
  of: [...PEOPLE, 'dave', 'eve'],
  place: [...PLACES, 'computer'],
  server: [0, 1, 2],
  pool: [...POOLS, 'nearby', 'elsewhere'],
  groupSize: [...GROUP_SIZES, 4],
};

function hasDeclaredValues(value: JsonValue): boolean {
  if (typeof value !== 'object' || value === null) return true;
  return Object.entries(value).every(([field, given]) => {
    if (field === 'rating') return given === null || typeof given === 'number';
    if (field === 'range')
      return typeof given === 'number' && (given === -1 || given >= 0);
    return DECLARED_VALUES[field]?.includes(given) ?? true;
  });
}

export function isMatchmakingStep({ action, args }: ScenarioStep): boolean {
  if (action === 'statementFails' || action === 'answerIsLost')
    return (
      (action === 'answerIsLost' || args.length > 0) &&
      args.length <= 2 &&
      args.every(
        (position) =>
          typeof position === 'number' &&
          Number.isSafeInteger(position) &&
          position > 0
      )
    );
  return args.every(hasDeclaredValues);
}

export const MATCHMAKING_ACTIONS = [
  wait,
  stop,
  changeRange,
  requestArrivesAgain,
  setAvailable,
  setRestriction,
  connection,
  pairUp,
  pairUpEverywhere,
  statementFails,
  answerIsLost,
  ready,
  httpStatus,
];

export const OVERLAPPING_ACTIONS = [
  'wait',
  'stop',
  'changeRange',
  'requestArrivesAgain',
  'setAvailable',
  'setRestriction',
  'pairUp',
  'pairUpEverywhere',
] as const;
