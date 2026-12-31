import { describe, expect, test } from 'bun:test';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { catalogProblems } from '@platform/deterministic-scenario-shared/target';
import { RELIABLE_NETWORK } from '@platform/test-runtime-shared/network-state';
import { createRng } from '@platform/test-runtime-shared/rng';
import type { Mailbox, Trouble } from './mailbox-fixture';
import {
  INVARIANTS,
  mailboxDefinition,
  mailboxSystem,
  mailboxTarget,
} from './mailbox-fixture';

const SETUP = {
  fidelity: 'in-process',
  seed: 1,
  input: null,
  network: null,
  decisions: null,
} as const;
const LETTER: ScenarioStep = { action: 'post', args: ['ann', 8] };

function performing(trouble: Trouble | null, ...steps: ScenarioStep[]) {
  return mailboxTarget(trouble).play(
    SETUP,
    async (session) => {
      for (const step of steps) await session.perform(step);
    },
    null
  );
}

describe('a failure keeps where it happened and what kind it is', () => {
  test.each<[Trouble, string, string | null, string]>([
    ['cannot-open', 'crash', null, 'open'],
    ['jams', 'crash', null, 'steps'],
    ['drops-long-letters', 'invariant', 'mailbox.everything-arrives', 'settle'],
    ['cannot-close', 'crash', null, 'close'],
    ['leaves-the-light-on', 'invariant', 'mailbox.light-goes-out', 'close'],
  ])('%s is a %s failure', async (trouble, kind, invariant, phase) => {
    const { failure } = await performing(trouble, LETTER);
    expect(failure).toMatchObject({ kind, invariant, phase });
  });

  test('a wait that never ends is a stall, not a hang', async () => {
    const alarms: (() => void)[] = [];
    const target = mailboxTarget(null, () => {
      alarms.at(-1)?.();
      return new Promise<void>(() => undefined);
    });
    const { failure } = await target.play(SETUP, async () => undefined, {
      stallMs: 20,
      timers: {
        setTimeout: (ring) => alarms.push(ring),
        clearTimeout: () => undefined,
        setInterval: () => 0,
        clearInterval: () => undefined,
      },
    });
    expect(failure).toMatchObject({
      kind: 'stalled',
      phase: 'settle',
      message: 'settling did not finish within 20 ms of wall time',
    });
  });

  test('a sampler that throws is a generator failure', async () => {
    const { failure } = await mailboxTarget('picks-nobody').play(
      SETUP,
      async (session) => {
        await session.propose(['post'], createRng(1));
      },
      null
    );
    expect(failure).toMatchObject({ kind: 'generator', invariant: null });
  });
});

test('a sound system passes and every contract was evaluated', async () => {
  const { failure, checks, commands, virtualMs } = await performing(
    null,
    LETTER,
    { action: 'elapse', args: [100] },
    { action: 'shut', args: [] },
    LETTER
  );
  expect(failure).toBeNull();
  expect(Object.values(checks).every((count) => count > 0)).toBe(true);
  expect(commands).toMatchObject({ applied: 3, skipped: 1 });
  expect(virtualMs).toBeGreaterThanOrEqual(1_100);
});

test('a scenario plays in the time zone it names, or else in the same one everywhere', async () => {
  const hours: number[] = [];
  const machine = process.env['TZ'];
  process.env['TZ'] = 'Asia/Tokyo';
  try {
    for (const setup of [SETUP, { ...SETUP, zone: 'Asia/Kolkata' } as const])
      await mailboxTarget(null).play(
        setup,
        () => {
          hours.push(new Date(0).getHours());
          return Promise.resolve();
        },
        null
      );
    hours.push(new Date(0).getHours());
  } finally {
    if (machine === undefined) delete process.env['TZ'];
    else process.env['TZ'] = machine;
  }
  expect(hours).toEqual([0, 5, 9]);
});

test('a loss recorded for one letter never falls on a letter of the recovery', async () => {
  const lastLetter = (restore: boolean) =>
    systemTarget<Mailbox>({
      ...mailboxDefinition(null, () => Promise.resolve()),
      settle: async ({ run, surface }) => {
        const { network } = surface.session;
        if (restore) network.restore(RELIABLE_NETWORK);
        surface.posted += 1;
        network.send('office', 'ann', 'ann:last');
        await run.advanceTime(1_000);
      },
    });
  const pinned = {
    ...SETUP,
    decisions: {
      network: {
        rest: 'reliable',
        picks: [{ link: 'office>ann', nth: 1, deliveries: [] }],
      },
    },
  } as const;
  const play = (restore: boolean, letters: number) =>
    lastLetter(restore).play(
      pinned,
      async (session) => {
        for (let sent = 0; sent < letters; sent++)
          await session.perform(LETTER);
      },
      null
    );
  const missing = { invariant: 'mailbox.everything-arrives' };
  expect((await play(true, 1)).failure).toBeNull();
  expect((await play(true, 2)).failure).toMatchObject(missing);
  expect((await play(false, 1)).failure).toMatchObject(missing);
});

test('overlapping steps start together and are recorded as one step', async () => {
  const { failure, scenario, timeline, features } = await performing(null, {
    action: 'together',
    args: [
      [
        { action: 'post', args: ['ann', 1] },
        { action: 'post', args: ['bob', 2] },
      ],
    ],
  });
  expect(failure).toBeNull();
  expect(scenario.steps).toHaveLength(1);
  expect(timeline[0]?.messages).toEqual({ from: 0, to: 2 });
  expect(features).toEqual(
    expect.arrayContaining(['act:together', 'act:post'])
  );
});

test('a target accepts a step only when every branch of it is in contract', () => {
  const { accepts } = mailboxTarget(null);
  const branch = (pages: number) => ({ action: 'post', args: ['ann', pages] });
  expect(accepts(branch(1))).toBe(true);
  expect(accepts(branch(0))).toBe(false);
  expect(accepts({ action: 'elapse', args: [0] })).toBe(true);
  expect(accepts({ action: 'together', args: [[branch(1), branch(2)]] })).toBe(
    true
  );
  expect(accepts({ action: 'together', args: [[branch(1), branch(0)]] })).toBe(
    false
  );
});

describe('a target that hides something is refused', () => {
  const definition = {
    id: 'test/mailbox',
    title: 'A mailbox',
    domain: 'realtime',
    sources: ['platform/testing/deterministic-scenario-shared/tests'],
    mechanisms: [],
    simulation: '',
    system: mailboxSystem(null),
    invariants: [],
    maxSteps: 1,
  } as const;

  test('a registered property without an invariant', () => {
    expect(() => systemTarget<Mailbox>(definition)).toThrow(
      'declare an invariant for nothingInvented'
    );
  });

  test('a fault on an action that does not exist', () => {
    expect(() =>
      systemTarget<Mailbox>({
        ...definition,
        invariants: INVARIANTS,
        overlapping: ['shred'],
      })
    ).toThrow('no action is named shred');
  });

  test('a declared fault needs an injection monitor', () => {
    expect(() =>
      systemTarget<Mailbox>({
        ...definition,
        invariants: INVARIANTS,
        faults: {
          shut: {
            fault: 'process-restart',
            boundary: 'mailbox',
            level: 'ordinary',
            contract: 'The mailbox may shut during delivery.',
          },
        },
      })
    ).toThrow('declare watchFaults for shut');
  });
});

test('an incomplete catalog names every gap', () => {
  const target = mailboxTarget(null);
  const first = target.invariants.find(
    ({ id }) => id === 'mailbox.nothing-invented'
  );
  if (first === undefined) throw new Error('the fixture has invariants');
  expect(catalogProblems(target)).toEqual([]);
  expect(
    catalogProblems({
      ...target,
      sources: [],
      simulation: ' ',
      actions: target.actions.map((action) => ({
        ...action,
        fault: {
          fault: 'timeout',
          boundary: 'post office',
          level: 'ordinary',
          contract: 'Post can be late.',
        },
      })),
      invariants: [first, { ...first, contract: '' }],
    })
  ).toEqual([
    'test/mailbox@sound: invariant mailbox.nothing-invented is listed twice',
    'test/mailbox@sound: mailbox.nothing-invented states no contract',
    'test/mailbox@sound: name the packages this target exercises',
    'test/mailbox@sound: a target needs an action that is no fault',
    'test/mailbox@sound: describe what the simulation leaves out',
  ]);
});
