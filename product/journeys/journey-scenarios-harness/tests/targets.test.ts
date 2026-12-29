import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import {
  catalogProblems,
  type ScenarioTarget,
} from '@platform/deterministic-scenario-shared/target';
import { begun, createBelief } from '../src/belief';
import { seeWhereItIs } from '../src/errands';
import type { SpaceFacts } from '../src/journey-model';
import {
  createJourneyModel,
  mayBeBlocked,
  tieBetween,
} from '../src/journey-model';
import type { JourneyWorld } from '../src/journey-world';
import { isHosting, worldOf } from '../src/journey-world';
import { OUTAGE_COMMANDS } from '../src/outages';
import {
  gameAfter,
  LEFT_OUT_GAMES,
  PLAYABLE_GAMES,
} from '../src/playable-games';
import {
  appTarget,
  JOURNEY_TARGETS,
  PEOPLE_TARGET,
  PERSONAL_COMMANDS,
  SPACES_TARGET,
} from '../src/targets';
import { INNOCENT } from './app-defects';
import { brokenIn, lookWhenEveryStepWasPossible } from './defect-checks';

async function journeySites(
  target: ScenarioTarget,
  steps: readonly ScenarioStep[]
) {
  const setup = target === SPACES_TARGET ? INNOCENT.space : INNOCENT.friends;
  const result = await replayScenario(
    target,
    { ...setup, target: target.id, steps },
    null
  );
  expect(result.failure).toBeNull();
  expect(result.timeline).toHaveLength(steps.length);
  const bindings = target.actions
    .filter(({ fault }) => fault !== null)
    .map(({ name }) => name)
    .sort();
  const sites = result.timeline.map((entry) => entry.sites);
  for (const step of sites)
    expect(Object.keys(step ?? {}).sort()).toEqual(bindings);
  return sites;
}

const REMOVE = { action: 'removeFriend', args: ['alice', 'bob'] };

test('journeys offer faults only on eligible device requests and database trips', async () => {
  const [step] = await journeySites(appTarget(), [REMOVE]);
  for (const name of [
    'requestsFail',
    'requestsWait',
    'answersGetLost',
    'phoneGetsSlow',
    'phoneGetsVerySlow',
  ]) {
    expect(step?.[name]).toContainEqual({
      args: ['alice'],
      placement: 'before',
      fired: false,
      ...(name === 'answersGetLost' && { phase: 'before-ack' }),
    });
  }
  expect(
    step?.['loseConnection']
      ?.filter((site) => site.placement === 'initial')
      .map((site) => site.args)
  ).toEqual([['alice'], ['bob']]);
});

test.each([
  'requestsFail',
  'requestsWait',
  'answersGetLost',
  'phoneGetsSlow',
  'phoneGetsVerySlow',
])(
  '%s fires only on the affected device when the app uses it',
  async (action) => {
    const target = action === 'phoneGetsVerySlow' ? appTarget() : PEOPLE_TARGET;
    const phone = action.startsWith('phone');
    const args = [phone ? 'carol' : 'alice'];
    const [arm, work] = await journeySites(target, [
      { action, args },
      phone ? { action: 'signIn', args: ['carol', 'carol'] } : REMOVE,
    ]);
    expect(arm?.[action]?.filter((site) => site.fired)).toEqual([]);
    expect(work?.[action]?.filter((site) => site.fired)).toEqual([
      {
        args,
        fired: true,
        placement: 'before',
        ...(action === 'answersGetLost' && { phase: 'before-ack' }),
      },
    ]);
  }
);

test('space outages record only new partitions and the loss of a running server', async () => {
  const [first, repeated, second, server] = await journeySites(SPACES_TARGET, [
    { action: 'loseRoomConnection', args: ['alice'] },
    { action: 'loseConnection', args: ['alice'] },
    { action: 'loseConnection', args: ['bob'] },
    { action: 'loseServer', args: [] },
  ]);
  expect(first?.['loseRoomConnection']).toContainEqual({
    args: ['alice'],
    fired: true,
  });
  expect(repeated?.['loseConnection']).toEqual([
    { args: ['bob'], placement: 'after' },
  ]);
  expect(second?.['loseConnection']).toEqual([{ args: ['bob'], fired: true }]);
  expect(second?.['loseRoomConnection']).toEqual([]);
  expect(server?.['loseServer']).toEqual([{ args: [], fired: true }]);
});

test.each(JOURNEY_TARGETS.map((target) => [target.id, target] as const))(
  '%s is described completely',
  (_id, target) => {
    expect(catalogProblems(target)).toEqual([]);
  }
);

test('a command only leads to commands that exist', () => {
  const commands = [...PERSONAL_COMMANDS, ...OUTAGE_COMMANDS];
  const names = new Set(commands.map(({ name }) => name));
  expect(
    commands
      .flatMap(({ leadsTo }) => leadsTo)
      .filter((name) => !names.has(name))
  ).toEqual([]);
});

test.each(
  PLAYABLE_GAMES.map(({ id, refusedOpenings }) => [id, refusedOpenings])
)(
  '%s has opening moves that can be sent and that its rules refuse',
  (_id, refusedOpenings) => {
    expect(refusedOpenings.length).toBeGreaterThan(0);
    expect(refusedOpenings).not.toContain('');
  }
);

const MORE_THAN_TWO = 'it needs more than two people';
const NO_TURNS = 'it has no discrete turns';

test('a registered game is played here unless it is known why not', () => {
  expect(
    Object.fromEntries(LEFT_OUT_GAMES.map(({ id, missing }) => [id, missing]))
  ).toEqual({
    battleship:
      'each player first arranges a private setup, which starting a game here does not do',
    'word-tiles': 'its hands are dealt, so no recorded line fits every deal',
    'quoridor-four': MORE_THAN_TWO,
    'quoridor-hill': MORE_THAN_TWO,
    'word-tiles-3': MORE_THAN_TWO,
    'word-tiles-4': MORE_THAN_TWO,
    hearts: MORE_THAN_TWO,
    pong: NO_TURNS,
    'light-cycles': NO_TURNS,
    'light-cycles-3': NO_TURNS,
    'light-cycles-4': NO_TURNS,
  });
});

test('only the creator may cancel a game once both players have moved', () => {
  const next = gameAfter(9);
  expect(next('playing after 1', { kind: 'cancel', by: 'second' })).toEqual([
    'cancelled after 1',
  ]);
  expect(next('playing after 2', { kind: 'cancel', by: 'second' })).toEqual([
    'playing after 2',
  ]);
  expect(next('playing after 2', { kind: 'cancel', by: 'first' })).toEqual([
    'cancelled after 2',
  ]);
  expect(next('first won after 9', { kind: 'cancel', by: 'first' })).toEqual([
    'first won after 9',
  ]);
});

test('nobody is expected to start a game while a block may lie between them', () => {
  const model = createJourneyModel();
  const { facts, side } = tieBetween(model, 'bob', 'alice');
  const choose = (choice: 'block' | 'unblock') =>
    begun(facts.tie, { by: side, choice, declinedToday: false });
  const block = choose('block');
  expect(mayBeBlocked(model, 'alice', 'bob')).toBe(true);
  expect(mayBeBlocked(model, 'alice', 'carol')).toBe(false);
  expect(mayBeBlocked(model, 'alice', 'guest on bob')).toBe(false);
  block.finish();
  choose('unblock').finish();
  expect(mayBeBlocked(model, 'alice', 'bob')).toBe(false);
});

test('a host is only hosting a space from devices that have opened that space', () => {
  const world: Pick<JourneyWorld, 'model' | 'outages'> = {
    model: createJourneyModel(),
    outages: new Map(),
  };
  begun(world.model.devices.bob.holder, {
    kind: 'sign in',
    person: 'bob',
  }).finish();
  begun(world.model.devices.tablet.holder, {
    kind: 'sign in',
    person: 'bob',
  }).finish();
  world.model.devices.bob.app = 'open';
  world.model.devices.tablet.app = 'open';
  const space: SpaceFacts = {
    link: '/space/test',
    host: 'bob',
    hostDevice: 'tablet',
    openOn: new Set(['tablet']),
    server: { heardOfIt: true },
    status: createBelief<'open' | 'stopped', 'stop'>('open', () => ['stopped']),
    visitors: new Map(),
    table: { game: null, puzzles: null },
  };
  expect(isHosting(world, space)).toBe(true);
  world.outages.set('room lost on tablet', {
    device: 'tablet',
    kind: 'room lost',
    lift: async () => undefined,
  });
  expect(isHosting(world, space)).toBe(false);
  space.openOn.add('bob');
  expect(isHosting(world, space)).toBe(true);
});

test('a guest can try a second space and return to friends in the first', async () => {
  const target = appTarget({ look: lookWhenEveryStepWasPossible });
  const steps = [
    { action: 'stepOutOfSpace', args: ['alice'] },
    { action: 'startAnotherSpace', args: ['alice'] },
    { action: 'joinSpace', args: ['carol', 0] },
    { action: 'returnToSpace', args: ['alice', 0] },
    { action: 'startGame', args: ['alice', 'bob', 0] },
  ];
  const result = await replayScenario(
    target,
    { ...INNOCENT.space, steps },
    null
  );
  expect(result.failure).toBeNull();
  expect(result.commands.applied).toBe(steps.length);
});

const TABLET_OPENS_THE_LINK_WHILE_THE_HOST_IS_AWAY: readonly ScenarioStep[] = [
  { action: 'signIn', args: ['carol', 'carol'] },
  { action: 'joinSpace', args: ['carol', 0] },
  { action: 'signIn', args: ['tablet', 'carol'] },
  { action: 'loseRoomConnection', args: ['alice'] },
  { action: 'elapse', args: [30_000] },
  { action: 'joinSpace', args: ['tablet', 0] },
];

async function afterTheLink(
  steps: readonly ScenarioStep[]
): Promise<{ readonly broken: string; readonly places: readonly string[] }> {
  const places: string[] = [];
  const target = appTarget({
    look: async (s) => {
      const { devices } = worldOf(s).model;
      for (const device of ['carol', 'tablet'] as const) {
        const { at, door } = devices[device];
        if (at !== null) places.push(`${device} is inside`);
        if (door !== null) places.push(`${device} is at the door`);
      }
      return lookWhenEveryStepWasPossible(s);
    },
  });
  const broken = await brokenIn(target, {
    ...INNOCENT.space,
    steps: [...TABLET_OPENS_THE_LINK_WHILE_THE_HOST_IS_AWAY, ...steps],
  });
  return { broken, places };
}

const HOST_RETURNS = { action: 'connectionRecovers', args: ['alice'] };
const TABLET_JOINS = { action: 'joinSpace', args: ['tablet', 0] };
const TABLET_LEAVES = { action: 'leaveSpace', args: ['tablet'] };
const TABLET_STEPS_OUT = { action: 'stepOutOfSpace', args: ['tablet'] };

// regression: space-door-counts-as-inside
test.each([
  ['is not in it', []],
  ['has no way to leave it', [TABLET_LEAVES]],
])(
  'a device at the door of a space %s, even when its person is inside',
  async (_what, steps) => {
    expect(await afterTheLink([HOST_RETURNS, ...steps])).toEqual({
      broken: 'nothing',
      places: ['carol is inside', 'tablet is at the door'],
    });
  }
);

test('a device that was in a space and is left at its door is reported', async () => {
  const target = appTarget({
    look: async (s) => {
      const world = worldOf(s);
      present(world.model.spaces[0], 'the space').openOn.add('tablet');
      await seeWhereItIs(s, world, 'tablet');
      return lookWhenEveryStepWasPossible(s);
    },
  });
  const steps = [...TABLET_OPENS_THE_LINK_WHILE_THE_HOST_IS_AWAY, HOST_RETURNS];
  expect(await brokenIn(target, { ...INNOCENT.space, steps })).toBe(
    'app.recovers-from-outages'
  );
});

test.each([
  ['join once the host is back', [HOST_RETURNS, TABLET_JOINS, TABLET_LEAVES]],
  ['leave while the host is away', [TABLET_LEAVES]],
])('a device at the door of a space may %s', async (_choice, steps) => {
  expect(await afterTheLink(steps)).toEqual({ broken: 'nothing', places: [] });
});

test('a device at the door of a space may step back to the lobby', async () => {
  expect(await afterTheLink([HOST_RETURNS, TABLET_STEPS_OUT])).toEqual({
    broken: 'nothing',
    places: ['carol is inside'],
  });
});
