import type { ScenarioStep } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { gen } from '@pkgs/harness-root-shared-ts/fast-check';
import type { JsonValue } from '@pkgs/harness-root-shared-ts/json';
import {
  NameAttr,
  RatingAttr,
  RegionAttr,
  ratingWithin,
} from '@pkgs/matchmaking-root-harness-ts/attrs';
import {
  deviceAt,
  deviceConnected,
  deviceView,
} from '@pkgs/matchmaking-root-harness-ts/devices';
import type { DistanceFormula } from '@pkgs/matchmaking-root-shared-ts/types';
import fc from 'fast-check';
import { unmatchedGroup } from './matchmaking-judge';
import type { Asked, Known, Ledger } from './matchmaking-ledger';
import { isAvailable, openWaits, waitsOf } from './matchmaking-ledger';
import {
  GROUP_SIZES,
  PEOPLE,
  PLACES,
  POOLS,
  pairOf,
  RANGES,
  RATINGS,
} from './matchmaking-people';
import type { MatchmakingWorld } from './matchmaking-world';
import {
  answeredAt,
  finishAct,
  nextRequest,
  serverAt,
} from './matchmaking-world';

type At = {
  readonly person: string;
  readonly place: string;
  readonly server: number;
};
type WaitRef = { readonly of: string; readonly back: number };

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

function deviceOf(world: MatchmakingWorld, at: At) {
  const { id: replicaId } = serverAt(world, at.server);
  return deviceAt(world.matchmaking, {
    person: at.person,
    place: at.place,
    replicaId,
  });
}

function formulasFor(
  range: number,
  pool: string | null
): readonly DistanceFormula[] {
  return [
    {
      ...ratingWithin(range),
      ...(pool === null ? {} : { partition: [{ tag: RegionAttr }] }),
    },
  ];
}

function waitAt(
  { ledger }: MatchmakingWorld,
  { of, back }: WaitRef
): Known | undefined {
  return waitsOf(ledger, of).at(-1 - back);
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

const wait = defineAction({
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
  act: async (
    world: MatchmakingWorld,
    {
      rating,
      range,
      pool,
      groupSize,
      ...at
    }: At & {
      readonly rating: number;
      readonly range: number;
      readonly pool: string | null;
      readonly groupSize: number;
    }
  ) => {
    const requestId = nextRequest(world);
    const input = {
      ownerId: at.person,
      requestId,
      data: {
        ...RatingAttr(rating),
        ...NameAttr(at.person),
        ...(pool === null ? {} : RegionAttr(pool)),
      },
      formulas: formulasFor(range, pool),
      groupSize,
    };
    world.ledger.asked.set(requestId, {
      kind: 'begin',
      person: at.person,
      input,
      wish: { rating, range, pool, groupSize },
    });
    const device = deviceOf(world, at);
    const answer = await world.database.persist(() => device.begin(input));
    if (answer?.outcome === 'started' && answer.participantId !== null)
      world.matchmaking.owners.set(answer.participantId, at.person);
    await finishAct(world);
  },
});

const stop = defineAction({
  name: 'stop',
  enabled: ({ ledger }: MatchmakingWorld) => ledger.waits.size > 0,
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
  act: async (
    world: MatchmakingWorld,
    { whose, ...at }: At & { readonly whose: WaitRef }
  ) => {
    const participantId = waitAt(world, whose)?.wait.id ?? 'nobody-s-wait';
    const requestId = nextRequest(world);
    world.ledger.asked.set(requestId, {
      kind: 'stop',
      person: at.person,
      waitId: participantId,
    });
    const device = deviceOf(world, at);
    await world.database.persist(() =>
      device.stop({ participantId, requestId })
    );
    await finishAct(world);
  },
});

const changeRange = defineAction({
  name: 'changeRange',
  enabled: ({ ledger }: MatchmakingWorld) => ledger.waits.size > 0,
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
  act: async (
    world: MatchmakingWorld,
    {
      whose,
      range,
      ...at
    }: At & { readonly whose: WaitRef; readonly range: number }
  ) => {
    const known = waitAt(world, whose);
    const waitId = known?.wait.id ?? 'nobody-s-wait';
    const requestId = nextRequest(world);
    world.ledger.asked.set(requestId, {
      kind: 'change',
      person: at.person,
      waitId,
      range,
    });
    const device = deviceOf(world, at);
    await world.database.persist(() =>
      device.change(
        { participantId: waitId, requestId },
        formulasFor(range, known?.wait.pool ?? null)
      )
    );
    await finishAct(world);
  },
});

async function sendAgain(
  world: MatchmakingWorld,
  [requestId, asked]: readonly [string, Asked],
  index: number
): Promise<void> {
  const { mm } = serverAt(world, index);
  if (asked.kind === 'begin') {
    await mm.join(asked.input);
    return;
  }
  const request = {
    ownerId: asked.person,
    participantId: asked.waitId,
    requestId,
  };
  if (asked.kind === 'stop') {
    await mm.leave(request);
    return;
  }
  const pool = world.ledger.waits.get(asked.waitId)?.wait.pool ?? null;
  await mm.updateFormulas(request, formulasFor(asked.range, pool));
}

const requestArrivesAgain = defineAction({
  name: 'requestArrivesAgain',
  enabled: ({ ledger }: MatchmakingWorld) => ledger.answers.size > 0,
  sample: ({ ledger }: MatchmakingWorld) =>
    gen(fc.tuple(fc.nat({ max: ledger.answers.size - 1 }), server)),
  act: async (world: MatchmakingWorld, back: number, index: number) => {
    const answered = answeredAt(world.ledger, back);
    if (answered === undefined) return;
    await world.database.persist(() => sendAgain(world, answered, index));
    await finishAct(world);
  },
});

const setAvailable = defineAction({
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
      readonly server: number;
    }
  ) => {
    if (!claimForThisTurn(world.ledger, person)) return;
    const { mm } = serverAt(world, index);
    await world.database.persist(() => mm.setAvailable(person, available));
    await finishAct(world);
  },
});

const setRestriction = defineAction({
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
      world.matchmaking.mm.setRestriction(one, other, restricted)
    );
    await finishAct(world);
  },
});

const connection = defineAction({
  name: 'connection',
  sample: (world: MatchmakingWorld) =>
    gen(
      fc.record({ person: anybody, place }).map((device) => ({
        ...device,
        connected: !deviceConnected(world.matchmaking, device),
      }))
    ),
  act: async (
    world: MatchmakingWorld,
    {
      connected,
      ...device
    }: Omit<At, 'server'> & { readonly connected: boolean }
  ) => {
    const key = `${device.person} ${device.place}`;
    const shown = JSON.stringify(deviceView(world.matchmaking, device));
    await deviceAt(world.matchmaking, device).setConnected(connected);
    if (connected) world.lastViews.delete(key);
    else if (!world.lastViews.has(key)) world.lastViews.set(key, shown);
    await finishAct(world);
  },
});

function likelyToPair({ ledger, matchmaking }: MatchmakingWorld): number {
  return unmatchedGroup(ledger, matchmaking.ports.clock.now()) === null ? 1 : 8;
}

const pairUp = defineAction({
  name: 'pairUp',
  weight: likelyToPair,
  sample: () => gen(fc.tuple(server)),
  act: async (world: MatchmakingWorld, index: number) => {
    await world.database.attempt(() => serverAt(world, index).mm.tick());
    await finishAct(world);
  },
});

const pairUpEverywhere = defineAction({
  name: 'pairUpEverywhere',
  weight: (world: MatchmakingWorld) => likelyToPair(world) / 4,
  act: async (world: MatchmakingWorld) => {
    await Promise.all(
      [...world.matchmaking.replicas.values()].map(({ mm }) =>
        world.database.attempt(() => mm.tick())
      )
    );
    await finishAct(world);
  },
});

const LAST_STATEMENT = 12;

const statementFails = defineAction({
  name: 'statementFails',
  enabled: ({ database }: MatchmakingWorld) => !database.isExpected(),
  sample: () => gen(fc.tuple(fc.integer({ min: 1, max: LAST_STATEMENT }))),
  act: ({ database }: MatchmakingWorld, at: number) => {
    database.expect({ kind: 'statement-fails', at });
  },
});

const answerIsLost = defineAction({
  name: 'answerIsLost',
  enabled: ({ database }: MatchmakingWorld) => !database.isExpected(),
  act: ({ database }: MatchmakingWorld) => {
    database.expect({ kind: 'answer-is-lost' });
  },
});

const DECLARED_VALUES: Readonly<Record<string, readonly unknown[]>> = {
  person: PEOPLE,
  of: PEOPLE,
  place: PLACES,
  server: [0, 1, 2],
  rating: RATINGS,
  range: RANGES,
  pool: POOLS,
  groupSize: GROUP_SIZES,
};

function hasDeclaredValues(value: JsonValue): boolean {
  if (typeof value !== 'object' || value === null) return true;
  return Object.entries(value).every(
    ([field, given]) => DECLARED_VALUES[field]?.includes(given) ?? true
  );
}

export function isMatchmakingStep({ action, args }: ScenarioStep): boolean {
  const [first] = args;
  if (action === 'statementFails')
    return typeof first === 'number' && first >= 1 && first <= LAST_STATEMENT;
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
