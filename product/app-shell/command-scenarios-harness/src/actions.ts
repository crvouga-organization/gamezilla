import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { directFaults } from '@platform/deterministic-scenario-shared/system-definition';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type {
  Action,
  CatalogAction,
} from '@platform/test-runtime-shared/effect';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Rng } from '@platform/test-runtime-shared/rng';
import { between, oneOf, recipeFor, weighted } from './arguments';
import type { Command } from './commands';
import { COMMANDS, commandNamed } from './commands';
import { NO_TROUBLE } from './database';
import { send, sendAgain, workInBackground } from './moments';
import type { Device } from './people';
import { DEVICE_NAMES, MEMBERS, NOBODY, SECOND_DEVICE } from './people';
import { signInAt } from './personal-data';
import type { Envelope } from './product-server';
import type { PuzzleResult } from './puzzle-ratings';
import { playOf, puzzleResult, ratingOf } from './puzzle-ratings';
import { exampleFrom, isWellFormed } from './recipes';
import { hasRight, LEAVING } from './rights';
import { nowOn } from './stage';
import type { Asked, Delivery, FieldChange, NextTrouble, World } from './world';
import {
  canStopRetry,
  deviceNamed,
  envelopeFor,
  isFieldChange,
  signInOf,
} from './world';

const travelsAlone = ({ name }: Envelope): boolean =>
  commandNamed(name).needsConnection;

function requestsOf(delivery: Delivery): readonly Delivery[] {
  return delivery.envelopes.reduce<readonly Delivery[]>(
    (requests, envelope) => {
      const last = requests.at(-1);
      const envelopes = [...(last?.envelopes ?? []), envelope];
      return last === undefined || envelopes.some(travelsAlone)
        ? [...requests, { ...delivery, envelopes: [envelope] }]
        : [...requests.slice(0, -1), { ...last, envelopes }];
    },
    []
  );
}

async function sendInTurn(
  world: World,
  deliveries: readonly Delivery[]
): Promise<void> {
  const queues = deliveries.map(requestsOf);
  const rounds = Math.max(...queues.map(({ length }) => length));
  for (let round = 0; round < rounds; round += 1)
    await send(
      world,
      queues.flatMap((requests) => requests.slice(round, round + 1))
    );
}

function gather(world: World, delivery: Delivery): Promise<void> {
  const { memory } = world;
  const { gathering } = memory;
  if (gathering !== null) {
    const { deliveries } = gathering;
    const index = deliveries.findIndex(
      ({ device }) => device.name === delivery.device.name
    );
    const earlier = deliveries[index];
    if (earlier === undefined) deliveries.push(delivery);
    else
      deliveries[index] = {
        ...earlier,
        envelopes: [...earlier.envelopes, ...delivery.envelopes],
      };
    return gathering.over;
  }
  const deliveries = [delivery];
  const over = Promise.resolve().then(() => {
    memory.gathering = null;
    return sendInTurn(world, deliveries);
  });
  memory.gathering = { deliveries, over };
  return over;
}

function perform(
  world: World,
  device: Device,
  { isModified, ...asked }: Asked & { readonly isModified: boolean }
): Promise<void> {
  const envelope = envelopeFor(world, device, asked);
  const waiting = world.offline.get(device.name);
  if (waiting !== undefined && !isModified) {
    if (!travelsAlone(envelope)) waiting.push(envelope);
    return Promise.resolve();
  }
  return gather(world, {
    device,
    signIn: signInOf(world, device),
    envelopes: [envelope],
    isModified,
  });
}

type Choose = (world: World, command: Command, rng: Rng) => Device;

const devicesInUse = ({ point, gone }: World): readonly Device[] =>
  point.devices.filter(({ person }) => !gone.has(person));

function mostlyThoseWhoMay(
  world: World,
  { name, needsConnection }: Command,
  rng: Rng
): Device {
  const devices = devicesInUse(world).filter(
    (device) => !needsConnection || !world.offline.has(device.name)
  );
  const allowed = devices.filter((device) => hasRight(device, name));
  const offline = allowed.filter((device) => world.offline.has(device.name));
  return weighted(rng, [
    [offline.length > 0 ? 30 : 0, () => oneOf(rng, offline)],
    [allowed.length > 0 ? 80 : 0, () => oneOf(rng, allowed)],
    [17, () => oneOf(rng, devices)],
    [2, () => oneOf(rng, world.point.devices)],
  ]);
}

export function everyStanding(
  world: World,
  { name }: Command,
  rng: Rng
): Device {
  const devices = devicesInUse(world);
  const allowed = devices.filter((device) => hasRight(device, name));
  const others = devices.filter(
    (device) => device.name !== NOBODY && !hasRight(device, name)
  );
  return weighted(rng, [
    [allowed.length > 0 ? 55 : 0, () => oneOf(rng, allowed)],
    [others.length > 0 ? 45 : 0, () => oneOf(rng, others)],
    [3, () => deviceNamed(world, NOBODY)],
  ]);
}

function commandActions(choose: Choose) {
  return [...COMMANDS.values()].map((command) =>
    defineAction<World, [string, JsonValue]>({
      name: command.name,
      sample: (world) => (rng) => [
        choose(world, command, rng).name,
        recipeFor(command, rng),
      ],
      act: (world, device, recipe) =>
        perform(world, deviceNamed(world, device), {
          name: command.name,
          recipe,
          isModified: false,
        }),
    })
  );
}

export const RIGHTS_COMMANDS = commandActions(everyStanding);

const MOST_OFFLINE = 2;

export async function comeBack(world: World, name: string): Promise<void> {
  const envelopes = world.offline.get(name) ?? [];
  world.offline.delete(name);
  const device = deviceNamed(world, name);
  if (envelopes.length > 0)
    await gather(world, {
      device,
      signIn: signInOf(world, device),
      envelopes,
      isModified: false,
    });
}

const backgroundRound = defineAction<World>({
  name: 'backgroundRound',
  weight: 8,
  act: (world) => workInBackground(world, NO_TROUBLE),
});

const goesOffline = defineAction<World, [string]>({
  name: 'goesOffline',
  weight: 3,
  enabled: ({ offline }) => offline.size < MOST_OFFLINE,
  sample: (world) => (rng) => [
    oneOf(
      rng,
      devicesInUse(world).filter(
        ({ name }) => name !== NOBODY && !world.offline.has(name)
      )
    ).name,
  ],
  act: ({ offline }, name) => {
    if (!offline.has(name)) offline.set(name, []);
  },
});

const comesBack = defineAction<World, [string]>({
  name: 'comesBack',
  weight: 10,
  enabled: ({ offline }) => offline.size > 0,
  sample:
    ({ offline }) =>
    (rng) => [oneOf(rng, [...offline.keys()])],
  act: comeBack,
});

const peopleInUse = ({ gone }: World): readonly string[] =>
  MEMBERS.filter((person) => !gone.has(person));

const signsInAgain = defineAction<World, [string]>({
  name: 'signsInAgain',
  weight: 3,
  enabled: (world) => peopleInUse(world).length > 0,
  sample: (world) => (rng) => [oneOf(rng, peopleInUse(world))],
  act: async (world, person) => {
    if (!world.gone.has(person))
      await signInAt(world, person, nowOn(world.stage));
  },
});

const modifiedClientSends = defineAction<World, [string, string, JsonValue]>({
  name: 'modifiedClientSends',
  weight: 5,
  sample: (world) => (rng) => {
    const command = oneOf(rng, [...COMMANDS.values()]);
    return [
      mostlyThoseWhoMay(world, command, rng).name,
      command.name,
      recipeFor(command, rng, 'odd'),
    ];
  },
  act: (world, device, name, recipe) =>
    perform(world, deviceNamed(world, device), {
      name,
      recipe,
      isModified: true,
    }),
});

const sendsChangedFields = defineAction<
  World,
  [string, string, JsonValue, FieldChange]
>({
  name: 'sendsChangedFields',
  pool: false,
  act: (world, ...[sender, name, recipe, change]) =>
    perform(world, deviceNamed(world, sender), {
      name,
      recipe,
      change,
      isModified: true,
    }),
});

const TWO_DEVICES = [MEMBERS[0], SECOND_DEVICE] as const;
const WAYS = ['two attempts', 'one attempt'] as const;
const TIMES = ['together', 'in turn'] as const;

async function playPuzzle(
  world: World,
  device: Device,
  result: PuzzleResult
): Promise<void> {
  for (const asked of playOf(result, nowOn(world.stage)))
    await perform(world, device, { ...asked, isModified: false });
}

const ratesTwice = defineAction<
  World,
  [(typeof WAYS)[number], (typeof TIMES)[number], PuzzleResult, PuzzleResult]
>({
  name: 'ratesTwice',
  weight: 5,
  enabled: ({ gone }) => !gone.has(MEMBERS[0]),
  sample: () => (rng) => [
    oneOf(rng, WAYS),
    oneOf(rng, TIMES),
    puzzleResult(rng),
    puzzleResult(rng),
  ],
  act: async (world, way, time, ...results) => {
    const attempt = `attempt-${String(world.memory.sent)}`;
    const devices = TWO_DEVICES.map((name) => deviceNamed(world, name));
    const played = results.map((result, index) => ({
      result,
      device: present(devices[index], 'one of two devices'),
      attemptKey:
        way === 'one attempt' ? attempt : `${attempt}-${String(index)}`,
    }));
    for (const { device, result } of played)
      await playPuzzle(world, device, result);
    const ratings = played.map(
      ({ device, result, attemptKey }) =>
        () =>
          perform(world, device, {
            ...ratingOf(result, attemptKey),
            isModified: false,
          })
    );
    if (time === 'together') await Promise.all(ratings.map((rate) => rate()));
    else for (const rate of ratings) await rate();
  },
});

export const COURSE_ACTIONS: readonly CatalogAction<World>[] = [
  backgroundRound,
  goesOffline,
  comesBack,
  signsInAgain,
  modifiedClientSends,
  sendsChangedFields,
  ratesTwice,
];

const FAULT_WEIGHT = 4;
const LAST_STATEMENT = 24;

const isCalm = ({ memory }: World): boolean => memory.next.kind === 'none';

function next(name: string, trouble: NextTrouble): Action<World> {
  return defineAction<World>({
    name,
    weight: FAULT_WEIGHT,
    enabled: isCalm,
    act: ({ memory }) => {
      memory.next = trouble;
    },
  });
}

function nextCommit(
  name: string,
  kind: 'commit refused' | 'commit answer lost'
) {
  return defineAction<World, [number?]>({
    name,
    weight: FAULT_WEIGHT,
    enabled: isCalm,
    act: ({ memory }, at = 1) => {
      memory.next = { kind, at };
    },
  });
}

const nextStatementMeetsDeadlock = defineAction<World, [number]>({
  name: 'nextStatementMeetsDeadlock',
  weight: FAULT_WEIGHT,
  enabled: isCalm,
  sample: () => (rng) => [between(rng, 1, LAST_STATEMENT)],
  act: ({ memory }, at) => {
    memory.next = { kind: 'statement refused', at };
  },
});

export const savesOf = ({ moments }: World): readonly Delivery[] =>
  moments.flatMap(({ kind, reactions }) =>
    kind === 'saves' ? reactions.map(({ delivery }) => delivery) : []
  );

const arrivesAgain = defineAction<World, [number]>({
  name: 'arrivesAgain',
  weight: FAULT_WEIGHT,
  enabled: (world) => savesOf(world).length > 0,
  sample: (world) => (rng) => [between(rng, 0, savesOf(world).length - 1)],
  act: (world, index) => {
    const saves = savesOf(world);
    const { length } = saves;
    assert.positive(length, 'something was saved before');
    world.faults.visit('arrivesAgain', [index], true);
    return sendAgain(world, [present(saves[index % length], 'a save')]);
  },
});

const backgroundRoundStops = defineAction<World, [number]>({
  name: 'backgroundRoundStops',
  weight: FAULT_WEIGHT,
  sample: () => (rng) => [between(rng, 1, 2 * LAST_STATEMENT)],
  act: (world, at) => workInBackground(world, { kind: 'worker stops', at }),
});

const nextWorkerStops = defineAction<
  World,
  [number, 'after-commit'?] | ['retry']
>({
  name: 'nextWorkerStops',
  weight: (world) => (isCalm(world) ? FAULT_WEIGHT : 0),
  sample: () => (rng) => [between(rng, 1, LAST_STATEMENT)],
  act: ({ memory }, ...[at, phase]) => {
    if (at === 'retry') {
      assert.ok(canStopRetry(memory.next), 'a retry follows a save fault');
      memory.next = { ...memory.next, stopOnRetry: true };
      return;
    }
    memory.next = {
      kind: 'worker stops',
      at,
      afterCommit: phase === 'after-commit',
    };
  },
});

export const COMMAND_STEPS = {
  commands: commandActions(mostlyThoseWhoMay),
  arrivesAgain,
  signsInAgain,
  modifiedClientSends,
  sendsChangedFields,
  nextWorkerStops,
  nextRequestArrivesTwice: next('nextRequestArrivesTwice', {
    kind: 'arrives twice',
  }),
  nextAnswerIsLost: nextCommit('nextAnswerIsLost', 'commit answer lost'),
  nextCommitIsRefused: nextCommit('nextCommitIsRefused', 'commit refused'),
  nextStatementMeetsDeadlock,
};

export const FAULT_ACTIONS: readonly CatalogAction<World>[] = [
  COMMAND_STEPS.arrivesAgain,
  COMMAND_STEPS.nextRequestArrivesTwice,
  COMMAND_STEPS.nextAnswerIsLost,
  COMMAND_STEPS.nextCommitIsRefused,
  COMMAND_STEPS.nextStatementMeetsDeadlock,
  nextWorkerStops,
  backgroundRoundStops,
];

const PROOF_AGES_MS = [0, 1, 599_999, 600_000, 600_001, 3_600_000] as const;
const CLOCKS_AHEAD_BY_MS = [1, 60_000] as const;
const PRIVATE_COMMANDS = [LEAVING, 'requestPersonalDataExport'] as const;

function asksAfterSigningIn(
  name: string,
  agesMs: readonly number[]
): Action<World, [string, string, number]> {
  return defineAction<World, [string, string, number]>({
    name,
    weight: 6,
    enabled: (world) => peopleInUse(world).length > 0,
    sample: (world) => (rng) => [
      oneOf(rng, peopleInUse(world)),
      oneOf(rng, PRIVATE_COMMANDS),
      oneOf(rng, agesMs),
    ],
    act: async (world, person, command, ageMs) => {
      if (world.gone.has(person)) return;
      await signInAt(world, person, nowOn(world.stage) - ageMs);
      await perform(world, deviceNamed(world, person), {
        name: command,
        recipe: command === LEAVING ? { confirmed: true } : {},
        isModified: false,
      });
    },
  });
}

function futureSignIns(person: string) {
  return PRIVATE_COMMANDS.flatMap((command) =>
    CLOCKS_AHEAD_BY_MS.map((ms) => [person, command, -ms])
  );
}

export const watchProofs = directFaults((world: World) => ({
  asksWithASignInFromTheFuture: {
    choices: peopleInUse(world).flatMap(futureSignIns),
    evidence: world.moments.filter(({ fromMs, reactions }) =>
      reactions.some(
        ({ delivery }) => (delivery.signIn?.atMs ?? fromMs) > fromMs
      )
    ).length,
  },
}));

export const PROOF_ACTIONS: readonly CatalogAction<World>[] = [
  asksAfterSigningIn('asksAfterSigningIn', PROOF_AGES_MS),
  asksAfterSigningIn(
    'asksWithASignInFromTheFuture',
    CLOCKS_AHEAD_BY_MS.map((ms) => -ms)
  ),
];

const isDevice = (name: JsonValue | undefined): boolean =>
  DEVICE_NAMES.some((known) => known === name);

const isCount = (value: JsonValue | undefined): boolean =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

function isUsual(name: string, recipe: JsonValue): boolean {
  return (
    isWellFormed(recipe) && commandNamed(name).isValid(exampleFrom(recipe))
  );
}

type Accepts = (args: ScenarioStep['args']) => boolean;

const isPerson: Accepts = ([name]) => MEMBERS.some((person) => person === name);
const isDeviceNamed: Accepts = ([name]) => isDevice(name);
const isPlace: Accepts = ([at]) => isCount(at) && at !== 0;
const isPrivateRequest: Accepts = ([person = null, command, ageMs]) =>
  isPerson([person]) &&
  PRIVATE_COMMANDS.some((name) => name === command) &&
  Number.isInteger(ageMs);

const isModifiedRequest: Accepts = ([device, name, recipe = null]) =>
  isDevice(device) &&
  typeof name === 'string' &&
  COMMANDS.has(name) &&
  isWellFormed(recipe);

const ACCEPTS: ReadonlyMap<string, Accepts> = new Map([
  ['modifiedClientSends', isModifiedRequest],
  [
    'sendsChangedFields',
    (args) => isModifiedRequest(args) && isFieldChange(args[3]),
  ],
  ['goesOffline', isDeviceNamed],
  ['comesBack', isDeviceNamed],
  ['signsInAgain', isPerson],
  ['nextAnswerIsLost', (args) => args.length === 0 || isPlace(args)],
  ['nextCommitIsRefused', (args) => args.length === 0 || isPlace(args)],
  ['nextStatementMeetsDeadlock', isPlace],
  [
    'nextWorkerStops',
    (args) =>
      (args.length === 1 && args[0] === 'retry') ||
      (isPlace(args) &&
        (args.length === 1 ||
          (args.length === 2 && args[1] === 'after-commit'))),
  ],
  ['backgroundRoundStops', isPlace],
  ['arrivesAgain', ([index]) => isCount(index)],
  ['asksAfterSigningIn', isPrivateRequest],
  ['asksWithASignInFromTheFuture', isPrivateRequest],
]);

export function acceptsStep({ action, args }: ScenarioStep): boolean {
  const [device, recipe = null] = args;
  if (COMMANDS.has(action)) return isDevice(device) && isUsual(action, recipe);
  return ACCEPTS.get(action)?.(args) ?? true;
}
