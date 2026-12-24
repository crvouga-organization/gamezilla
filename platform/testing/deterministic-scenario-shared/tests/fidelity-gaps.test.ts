import { describe, expect, test } from 'bun:test';
import {
  doubtAbout,
  missingAt,
  unseenAt,
} from '@platform/deterministic-scenario-shared/fidelity-gaps';
import type {
  Scenario,
  ScenarioStep,
} from '@platform/deterministic-scenario-shared/scenario';
import { catalogProblems } from '@platform/deterministic-scenario-shared/target';
import type { Fidelity } from '@platform/deterministic-scenario-shared/taxonomy';
import type { Trouble } from './mailbox-fixture';
import {
  mailboxInTheStreet,
  mailboxTarget,
  STREET_GAPS,
} from './mailbox-fixture';

const LETTER: ScenarioStep = { action: 'post', args: ['ann', 8] };
const SHUT: ScenarioStep = { action: 'shut', args: [] };
const OVERLAP: ScenarioStep = {
  action: 'together',
  args: [
    [
      { action: 'post', args: ['ann', 1] },
      { ...SHUT, args: [] },
    ],
  ],
};
const LOSSY: NonNullable<Scenario['network']> = {
  latencyMeanMs: 1,
  latencyJitterMs: 0,
  dropProbability: 0.5,
  duplicateProbability: 0,
  reorderWindowMs: 0,
  partitionProbability: 0,
  healProbability: 1,
};

function play(
  trouble: Trouble | null,
  fidelity: Fidelity,
  ...steps: ScenarioStep[]
) {
  return mailboxInTheStreet(trouble).play(
    { fidelity, seed: 1, input: null, network: null, decisions: null },
    async (session) => {
      for (const step of steps) await session.perform(step);
    },
    null
  );
}

describe('what a fidelity cannot do is said, not ignored', () => {
  const target = mailboxInTheStreet(null);
  const at = (
    fidelity: Fidelity,
    steps: readonly ScenarioStep[],
    network: Scenario['network'] = null
  ) => missingAt(target, { steps, network }, fidelity);

  test('a scenario it can run misses nothing', () => {
    expect(at('localhost', [LETTER])).toEqual([]);
    expect(at('in-process', [LETTER, SHUT, OVERLAP], LOSSY)).toEqual([]);
  });

  test('a missing command is named once with its reason, also inside an overlap', () => {
    const reason = ['shut: only the postman has a key'];
    expect(at('localhost', [SHUT, LETTER, SHUT])).toEqual(reason);
    expect(at('localhost', [OVERLAP])).toEqual(reason);
  });

  test('network faults need a network that can be told to fail', () => {
    expect(at('localhost', [LETTER], LOSSY)).toEqual([
      'network faults: the post is real',
    ]);
  });

  test('a target that does not run there says where it runs', () => {
    expect(
      missingAt(
        mailboxTarget(null),
        { steps: [LETTER], network: null },
        'localhost'
      )
    ).toEqual([
      'test/mailbox@sound does not run localhost; it runs in-process',
    ]);
  });

  test('an invariant nobody can look at there is named with its reason', () => {
    expect(unseenAt(target, 'mailbox.light-goes-out', 'localhost')).toBe(
      'mailbox.light-goes-out: the light is inside'
    );
    expect(unseenAt(target, 'mailbox.light-goes-out', 'in-process')).toBeNull();
    expect(unseenAt(target, 'mailbox.everything-arrives', 'localhost')).toBe(
      null
    );
    expect(unseenAt(target, null, 'localhost')).toBeNull();
  });
});

test('a missing command is skipped at that fidelity and runs at the others', async () => {
  const street = await play(null, 'localhost', LETTER, SHUT, LETTER, OVERLAP);
  expect(street.commands).toMatchObject({ applied: 2, skipped: 2 });
  const simulated = await play(null, 'in-process', LETTER, SHUT);
  expect(simulated.commands).toMatchObject({ applied: 2, skipped: 0 });
});

test('noise while closing is no verdict there, because everything was judged before', async () => {
  const closed = (fidelity: Fidelity) =>
    play('squeaks-when-closing', fidelity, LETTER);
  expect((await closed('localhost')).failure).toBeNull();
  expect((await closed('in-process')).failure).toMatchObject({
    phase: 'close',
    errorName: 'RangeError',
  });
});

describe('a failure at a closer fidelity is doubted when it may be the machine', () => {
  const doubt = async (trouble: Trouble, fidelity: Fidelity) =>
    doubtAbout(
      mailboxInTheStreet(trouble),
      await play(trouble, fidelity, LETTER)
    );

  test('noise, a failed start and a crash say nothing about a contract', async () => {
    expect(await doubt('jams', 'localhost')).toBe(
      'RangeError: a busy street jams the lid'
    );
    expect(await doubt('cannot-open', 'localhost')).toBe(
      'the scenario could not start: the lid is stuck'
    );
    expect(await doubt('cannot-close', 'localhost')).toContain(
      'failed before a contract was judged'
    );
  });

  test('a broken invariant is no noise', async () => {
    expect(await doubt('drops-long-letters', 'localhost')).toBeNull();
  });

  test('a simulated failure is never doubted, because it repeats exactly', async () => {
    expect(await doubt('jams', 'in-process')).toBeNull();
  });
});

test('gaps that name nothing real are refused', () => {
  const target = mailboxInTheStreet(null);
  expect(catalogProblems(target)).toEqual([]);
  expect(
    catalogProblems({
      ...target,
      fidelities: ['in-process'],
      gaps: {
        localhost: {
          ...STREET_GAPS,
          actions: { shred: 'there is no shredder' },
          observations: { 'mailbox.is-red': 'it is dark' },
        },
      },
    })
  ).toEqual([
    'test/mailbox@sound: it lists gaps at localhost but does not run there',
    'test/mailbox@sound: localhost misses shred, which is no command',
    'test/mailbox@sound: localhost cannot see mailbox.is-red, which is no invariant',
  ]);
});
