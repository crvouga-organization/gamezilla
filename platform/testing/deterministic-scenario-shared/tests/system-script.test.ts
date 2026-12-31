import { expect, test } from 'bun:test';
import type { ScenarioOutcome } from '@platform/deterministic-scenario-shared/outcome';
import {
  readReplay,
  replayScenario,
} from '@platform/deterministic-scenario-shared/replay';
import { ScenarioError } from '@platform/deterministic-scenario-shared/system-script';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { createRng } from '@platform/test-runtime-shared/rng';
import type { Mailbox, Trouble } from './mailbox-fixture';
import {
  INVARIANTS,
  mailboxDefinition,
  post,
  STREET_GAPS,
  shut,
} from './mailbox-fixture';

const SETUP = {
  fidelity: 'in-process',
  seed: 1,
  input: null,
  network: null,
  decisions: null,
} as const;

function mailboxChecks({
  checks,
}: Pick<ScenarioOutcome, 'checks'>): readonly number[] {
  return Object.entries(checks).flatMap(([id, count]) =>
    id.startsWith('mailbox.') ? [count] : []
  );
}

function proven(trouble: Trouble | null) {
  return {
    ...mailboxDefinition(trouble, () => Promise.resolve()),
    invariants: INVARIANTS.map((spec) => ({
      ...spec,
      trust: 'proven' as const,
    })),
  };
}

test('a script uses registered actions, records time and finishes exactly once', async () => {
  const script = await systemTarget(proven(null)).open(SETUP);
  const other = defineAction<Mailbox>({ name: 'shut', act: () => undefined });
  await expect(script.apply(other)).rejects.toThrow('not registered');
  await expect(script.apply(post, 'ann', 0)).rejects.toThrow(
    'invalid arguments'
  );
  await expect(script.apply(post, 'ann', Number.NaN)).rejects.toThrow(
    'non-finite number'
  );
  await script.apply(post, 'ann', 3);
  await script.advanceTime(100);
  expect(await script.read(({ posted }) => posted)).toBe(1);
  await script.apply(shut);
  await expect(script.apply(post, 'ann', 3)).rejects.toThrow('disabled');
  const result = await script.finish();
  await script[Symbol.asyncDispose]();
  expect(await script.finish()).toBe(result);
  expect(result.failure).toBeNull();
  expect(result.scenario.steps.map(({ action }) => action)).toEqual([
    'post',
    'elapse',
    'shut',
  ]);
  expect(result.virtualMs).toBe(1100);
  expect(result.checks['mailbox.light-goes-out']).toBe(1);
  await expect(script.apply(shut)).rejects.toThrow('already finished');
});

test('a misused script fails its scenario, even when the caller hides that', async () => {
  const script = await systemTarget(proven(null)).open(SETUP);
  await expect(script.advanceTime(-1)).rejects.toThrow('non-negative');
  expect((await script.finish()).failure).toMatchObject({
    invariant: 'code.nothing-fails-unseen',
    message: 'elapsed milliseconds must be a non-negative integer',
  });
});

test('a failing action keeps the failing step and JSON evidence through cleanup', async () => {
  const target = systemTarget(proven('jams'));
  const script = await target.open(SETUP);
  try {
    await script.apply(post, 'ann', 8);
    throw new Error('a jam must fail');
  } catch (error) {
    if (!(error instanceof ScenarioError)) throw error;
    expect(error.outcome.failure).toMatchObject({
      phase: 'steps',
      step: 0,
      action: 'post',
    });
    expect(error.message).not.toContain('Counterexample:');
    const { scenario, fingerprint } = readReplay(
      JSON.parse(error.message.slice(error.message.indexOf('\n') + 1))
    );
    expect(
      (await replayScenario(target, scenario, null)).failure?.fingerprint
    ).toBe(fingerprint ?? undefined);
    expect(await script.finish()).toBe(error.outcome);
    await script[Symbol.asyncDispose]();
  }
});

test('only proven invariants gate authored steps, while exploration can challenge provisional ones', async () => {
  const target = systemTarget(
    mailboxDefinition('drops-long-letters', () => Promise.resolve())
  );
  const script = await target.open(SETUP);
  await script.apply(post, 'ann', 8);
  const result = await script.finish();
  expect(result.failure).toBeNull();
  expect(mailboxChecks(result)).toEqual([0, 0, 0]);
  expect(
    (await replayScenario(target, result.scenario, null)).failure?.invariant
  ).toBe('mailbox.everything-arrives');
});

test('gaps reject authored commands and give unobservable invariants no credit', async () => {
  const target = systemTarget({
    ...proven('leaves-the-light-on'),
    gaps: { 'in-process': STREET_GAPS },
  });
  await expect(
    target.open({ ...SETUP, fidelity: 'localhost' })
  ).rejects.toThrow('does not run');
  const script = await target.open(SETUP);
  await expect(script.apply(shut)).rejects.toThrow(
    'only the postman has a key'
  );
  const result = await script.finish();
  expect(result.failure).toBeNull();
  expect(result.unsupported).toEqual(STREET_GAPS.observations);
  await expect(
    replayScenario(
      target,
      {
        ...result.scenario,
        steps: [{ action: 'shut', args: [] }],
      },
      null
    )
  ).rejects.toThrow('only the postman has a key');
  await expect(
    replayScenario(
      target,
      {
        ...result.scenario,
        fidelity: 'localhost',
      },
      null
    )
  ).rejects.toThrow('does not run');
  expect(result.checks['mailbox.light-goes-out']).toBe(0);
  expect(result.features).not.toContain('inv:mailbox.light-goes-out');
});

test('a missing runtime capability excludes both kernel properties and direct checks', async () => {
  const definition = proven('leaves-the-light-on');
  const target = systemTarget({
    ...definition,
    runtimes: { localhost: 'limited' },
    settle: () => undefined,
    invariants: definition.invariants.map((spec) => ({
      ...spec,
      needs: ['virtualTime'],
    })),
  });
  const script = await target.open({ ...SETUP, fidelity: 'localhost' });
  const result = await script.finish();
  const replayed = await replayScenario(target, result.scenario, null);
  for (const outcome of [result, replayed]) {
    expect(outcome.failure).toBeNull();
    expect(mailboxChecks(outcome)).toEqual([0, 0, 0]);
    expect(outcome.unsupported?.['mailbox.nothing-invented']).toBe(
      'runtime lacks virtualTime'
    );
    expect(outcome.unsupported?.['mailbox.light-goes-out']).toBe(
      'runtime lacks virtualTime'
    );
  }
});

test('a failed initial observation still disposes the opened system', async () => {
  let closed = 0;
  const target = systemTarget({
    ...proven(null),
    observe: ({ session }) => {
      session.onDispose(() => {
        closed += 1;
      });
      throw new Error('cannot see the mailbox');
    },
  });
  await expect(target.open(SETUP)).rejects.toThrow('cannot see the mailbox');
  expect(closed).toBe(1);
});

test('disposal surfaces a failed closed check', async () => {
  const script = await systemTarget(proven('leaves-the-light-on')).open(SETUP);
  await expect(script[Symbol.asyncDispose]()).rejects.toThrow(
    'Counterexample: mailbox.light-goes-out'
  );
  expect((await script.finish()).failure?.phase).toBe('close');
});

test('polls replay every clock advance with the same step checks', async () => {
  const target = systemTarget(proven(null));
  const script = await target.open(SETUP);
  await script.apply(post, 'ann', 3);
  await script.never(({ posted }) => posted > 1, { forMs: 100 });
  await expect(
    script.until(({ posted }) => posted > 1, { maxMs: 50 })
  ).rejects.toThrow('predicate not met');
  expect(await script.until(({ posted }) => posted)).toBe(1);
  const outcome = await script.finish();
  expect(outcome.scenario.steps.map(({ action }) => action)).toEqual([
    'post',
    'elapse',
    'elapse',
    'elapse',
  ]);
  const replay = await replayScenario(target, outcome.scenario, null);
  expect(replay.failure).toBeNull();
  expect(replay.virtualMs).toBe(outcome.virtualMs);
  expect(replay.checks).toEqual(outcome.checks);
});

test('authored setup is replayable but never sampled, even when requested by name', async () => {
  const fixture = defineAction<Mailbox>({
    name: 'fixture',
    pool: false,
    act: (box) => {
      box.open = false;
    },
  });
  const target = systemTarget({
    ...proven(null),
    actions: [post, shut, fixture],
  });
  expect(target.actions.map(({ name }) => name)).toEqual(['post', 'shut']);
  const script = await target.open(SETUP);
  await script.apply(fixture);
  expect(await script.read(({ open }) => open)).toBe(false);
  const first = await script.finish();
  expect(first.scenario.steps.every(target.accepts)).toBe(true);
  expect(target.accepts({ action: 'unknown', args: [] })).toBe(false);
  const result = await replayScenario(target, first.scenario, null);
  expect(result.failure).toBeNull();
  expect(result.commands.applied).toBe(1);
  const generated = await target.play(
    SETUP,
    async (session) => {
      expect(await session.propose(['fixture'], createRng(1))).toBeNull();
    },
    null
  );
  expect(generated.failure).toBeNull();
});
