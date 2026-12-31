import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import { directFaults } from '@platform/deterministic-scenario-shared/system-definition';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type {
  Action,
  CatalogAction,
} from '@platform/test-runtime-shared/effect';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Rng } from '@platform/test-runtime-shared/rng';
import type { Trouble } from '@product/command-contents-harness/connection';
import { NO_TROUBLE } from '@product/command-contents-harness/connection';
import type { Device } from '@product/command-contents-harness/people';
import {
  MEMBERS,
  NOBODY,
  SECOND_DEVICE,
} from '@product/command-contents-harness/people';
import {
  between,
  mostlyEarly,
  oneOf,
  recipeFor,
} from '@product/product-server-harness/arguments';
import type { Command } from '@product/product-server-harness/commands';
import {
  COMMANDS,
  commandNamed,
} from '@product/product-server-harness/commands';
import type { Envelope } from '@product/product-server-harness/requests';
import { LEAVING } from '@product/product-server-harness/rights';
import { nowOn, reread } from '@product/product-server-harness/stage';
import type { Asked, FieldChange } from './envelopes';
import { envelopeFor } from './envelopes';
import { opensTheApp } from './kept-lists';
import { send, sendAgain, workInBackground } from './moments';
import { signInAt } from './personal-data';
import type { PuzzleResult } from './puzzle-ratings';
import { playOf, puzzleResult, ratingOf } from './puzzle-ratings';
import type { Prefer, Proposal } from './rehearsal';
import { mostlyAccepted } from './rehearsal';
import { leavesEveryRoom, roomSteps } from './room-actions';
import type { Choose } from './senders';
import { devicesInUse, everyStanding, mostlyThoseWhoMay } from './senders';
import type { Delivery, NextTrouble, World } from './world';
import { canStopRetry, deviceNamed, signInOf } from './world';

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

export function perform(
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

const drawnFor =
  (world: World, command: Command, choose: Choose, rng: Rng) =>
  (): Proposal => {
    const { name } = command;
    const recipe = recipeFor(command, rng);
    return { name, recipe, device: choose(world, { name, recipe }, rng) };
  };

function commandActions(
  choose: Choose,
  prefer: Prefer = (_world, draw) => draw()
) {
  return [...COMMANDS.values()].map((command) =>
    defineAction<World, [string, JsonValue]>({
      name: command.name,
      sample: (world) => async (rng) => {
        const draw = drawnFor(world, command, choose, rng);
        const { device, recipe } = await prefer(world, draw, rng);
        return [device.name, recipe];
      },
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
  weight: 5,
  enabled: ({ offline }) => offline.size < MOST_OFFLINE,
  sample: (world) => (rng) => [
    oneOf(
      rng,
      devicesInUse(world).filter(
        ({ name }) => name !== NOBODY && !world.offline.has(name)
      )
    ).name,
  ],
  act: async (world, name) => {
    if (world.offline.has(name)) return;
    world.offline.set(name, []);
    await leavesEveryRoom(world, deviceNamed(world, name));
  },
});

const comesBack = defineAction<World, [string]>({
  name: 'comesBack',
  weight: 24,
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
    const { name } = command;
    const recipe = recipeFor(command, rng, 'odd');
    return [mostlyThoseWhoMay(world, { name, recipe }, rng).name, name, recipe];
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

const ROOMS = roomSteps<World>({
  perform: (world, device, asked) =>
    perform(world, device, { ...asked, isModified: false }),
  inReach: (world) =>
    devicesInUse(world).filter(
      ({ name }) => name !== NOBODY && !world.offline.has(name)
    ),
  look: ({ memory, stage }) => {
    memory.contents = reread(stage.place, memory.contents);
  },
});

export const COURSE_ACTIONS: readonly CatalogAction<World>[] = [
  ...Object.values(ROOMS),
  backgroundRound,
  goesOffline,
  comesBack,
  opensTheApp,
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

const nextStatement = (
  name: string,
  kind: 'statement refused' | 'statement takes too long'
) =>
  defineAction<World, [number]>({
    name,
    weight: FAULT_WEIGHT,
    enabled: isCalm,
    sample: () => (rng) => [mostlyEarly(rng, LAST_STATEMENT)],
    act: ({ memory }, at) => {
      memory.next = { kind, at };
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

const troubledRound = (
  name: string,
  troubleAt: (at: number, phase?: 'after-commit') => Trouble
) =>
  defineAction<World, [number, 'after-commit'?]>({
    name,
    weight: FAULT_WEIGHT,
    sample: () => (rng) => [mostlyEarly(rng, 2 * LAST_STATEMENT)],
    act: (world, at, phase) => workInBackground(world, troubleAt(at, phase)),
  });

const TROUBLED_ROUNDS = [
  troubledRound('backgroundRoundStops', (at, phase) => ({
    kind: 'worker stops',
    at,
    afterCommit: phase === 'after-commit',
  })),
  troubledRound('backgroundCommitIsRefused', (at) => ({
    kind: 'commit refused',
    at,
  })),
  troubledRound('backgroundAnswerIsLost', (at) => ({
    kind: 'commit answer lost',
    at,
  })),
  troubledRound('backgroundStatementMeetsDeadlock', (at) => ({
    kind: 'statement refused',
    at,
  })),
  troubledRound('backgroundStatementTakesTooLong', (at) => ({
    kind: 'statement takes too long',
    at,
  })),
];

const nextWorkerStops = defineAction<
  World,
  [number, 'after-commit'?] | ['retry']
>({
  name: 'nextWorkerStops',
  weight: (world) => (isCalm(world) ? FAULT_WEIGHT : 0),
  sample: () => (rng) => [mostlyEarly(rng, LAST_STATEMENT)],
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
  commands: commandActions(mostlyThoseWhoMay, mostlyAccepted),
  rooms: ROOMS,
  backgroundRound,
  goesOffline,
  signsInAgain,
  modifiedClientSends,
  sendsChangedFields,
  nextWorkerStops,
  nextRequestArrivesTwice: next('nextRequestArrivesTwice', {
    kind: 'arrives twice',
  }),
  nextAnswerIsLost: nextCommit('nextAnswerIsLost', 'commit answer lost'),
  nextCommitIsRefused: nextCommit('nextCommitIsRefused', 'commit refused'),
  nextStatementMeetsDeadlock: nextStatement(
    'nextStatementMeetsDeadlock',
    'statement refused'
  ),
  nextStatementTakesTooLong: nextStatement(
    'nextStatementTakesTooLong',
    'statement takes too long'
  ),
};

export const FAULT_ACTIONS: readonly CatalogAction<World>[] = [
  arrivesAgain,
  COMMAND_STEPS.nextRequestArrivesTwice,
  COMMAND_STEPS.nextAnswerIsLost,
  COMMAND_STEPS.nextCommitIsRefused,
  COMMAND_STEPS.nextStatementMeetsDeadlock,
  COMMAND_STEPS.nextStatementTakesTooLong,
  nextWorkerStops,
  ...TROUBLED_ROUNDS,
];

const PROOF_AGES_MS = [0, 1, 599_999, 600_000, 600_001, 3_600_000] as const;
const CLOCKS_AHEAD_BY_MS = [1, 60_000] as const;
export const PRIVATE_COMMANDS = [LEAVING, 'requestPersonalDataExport'] as const;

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
