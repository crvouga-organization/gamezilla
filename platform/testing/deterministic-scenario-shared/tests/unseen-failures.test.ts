import { describe, expect, test } from 'bun:test';
import { crash } from '@platform/assert-shared/crash';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import { catalogProblems } from '@platform/deterministic-scenario-shared/target';
import { NOTHING_FAILS_UNSEEN } from '@platform/deterministic-scenario-shared/unseen-failures';
import type { StrayErrors } from '@platform/test-runtime-shared/stray-errors';
import { reportStrayErrors } from '@platform/test-runtime-shared/stray-errors';
import type { Trouble } from './mailbox-fixture';
import { mailboxTarget } from './mailbox-fixture';

const SETUP = {
  fidelity: 'in-process',
  seed: 1,
  input: null,
  network: null,
  decisions: null,
} as const;

const LONG_LETTER: ScenarioStep = { action: 'post', args: ['ann', 6] };
const SHORT_LETTER: ScenarioStep = { action: 'post', args: ['ann', 1] };

function performing(
  trouble: Trouble | null,
  steps: readonly ScenarioStep[],
  whileSettling?: () => Promise<void>
) {
  return mailboxTarget(trouble, whileSettling).play(
    SETUP,
    async (session) => {
      for (const step of steps) await session.perform(step);
    },
    null
  );
}

type Strays = {
  readonly source: StrayErrors;
  readonly listeners: Set<(error: unknown) => void>;
  readonly throwLater: (error: unknown) => void;
};

function strays(): Strays {
  const listeners = new Set<(error: unknown) => void>();
  const late: unknown[] = [];
  return {
    listeners,
    throwLater: (error) => {
      late.push(error);
    },
    source: {
      listen: (hear) => {
        listeners.add(hear);
        return () => {
          listeners.delete(hear);
        };
      },
      settle: () => {
        for (const error of late.splice(0))
          for (const hear of listeners) hear(error);
        return Promise.resolve();
      },
    },
  };
}

test('an assertion that other code hides fails the step it happened in and names its place', async () => {
  const { failure } = await performing('hides-a-broken-contract', [
    SHORT_LETTER,
    LONG_LETTER,
    SHORT_LETTER,
  ]);
  expect(failure).toMatchObject({
    kind: 'crash',
    invariant: NOTHING_FAILS_UNSEEN.id,
    phase: 'steps',
    step: 1,
    action: 'post',
    errorName: 'AssertCrashError',
    message: 'a letter fits through the slot',
  });
  expect(failure?.frames[0]).toContain('mailbox-fixture.ts');
  expect(failure?.frames[1]).toContain('hideTheJam');
});

test('a step that stops because of a hidden broken contract names the contract first and then what it led to', async () => {
  const { failure: hidden } = await performing('hides-a-broken-contract', [
    LONG_LETTER,
  ]);
  const { failure } = await performing('stops-after-a-hidden-broken-contract', [
    LONG_LETTER,
  ]);
  expect(failure).toMatchObject({
    kind: 'crash',
    invariant: NOTHING_FAILS_UNSEEN.id,
    phase: 'steps',
    step: 0,
    errorName: 'AssertCrashError',
    message:
      'a letter fits through the slot\nIt was followed by: no letter comes out',
  });
  expect(failure?.fingerprint).toBe(hidden?.fingerprint ?? 'none');
});

test('a broken contract that stops the step itself is told once', async () => {
  const { failure } = await performing('breaks-a-contract', [LONG_LETTER]);
  expect(failure).toMatchObject({
    kind: 'crash',
    invariant: null,
    phase: 'steps',
    message: 'a letter fits through the slot',
  });
});

test('an assertion that holds is no failure, and the claim counts as checked', async () => {
  const { failure, checks } = await performing('hides-a-broken-contract', [
    SHORT_LETTER,
  ]);
  expect(failure).toBeNull();
  expect(checks[NOTHING_FAILS_UNSEEN.id]).toBeGreaterThan(1);
});

describe('an error that only the environment hears', () => {
  test('fails the scenario it belongs to, also when it is heard after closing', async () => {
    const { source, throwLater, listeners } = strays();
    const forget = reportStrayErrors(source);
    try {
      const { failure } = await performing(null, [SHORT_LETTER], () => {
        throwLater(new RangeError('nobody waits for this'));
        return Promise.resolve();
      });
      expect(failure).toMatchObject({
        kind: 'crash',
        invariant: NOTHING_FAILS_UNSEEN.id,
        phase: 'close',
        errorName: 'RangeError',
        message: 'nobody waits for this',
      });
      expect(listeners.size).toBe(0);
      expect((await performing(null, [SHORT_LETTER])).failure).toBeNull();
    } finally {
      forget();
    }
  });

  test('explains the failure that stopped the scenario', async () => {
    const { source, throwLater, listeners } = strays();
    const forget = reportStrayErrors(source);
    try {
      throwLater(new RangeError('nobody waits for this'));
      const { failure } = await performing('jams', [LONG_LETTER]);
      expect(failure).toMatchObject({
        kind: 'crash',
        invariant: NOTHING_FAILS_UNSEEN.id,
        phase: 'steps',
        action: 'post',
        message: 'nobody waits for this\nIt was followed by: it is jammed',
      });
      expect(listeners.size).toBe(0);
    } finally {
      forget();
    }
  });

  test('stays with a scenario that never opened', async () => {
    const { source, throwLater, listeners } = strays();
    const forget = reportStrayErrors(source);
    try {
      throwLater('from a system that did not open');
      const { failure } = await performing('cannot-open', []);
      expect(failure).toMatchObject({
        phase: 'open',
        invariant: NOTHING_FAILS_UNSEEN.id,
        message:
          'from a system that did not open\nIt was followed by: the lid is stuck',
      });
      expect(listeners.size).toBe(0);
      expect((await performing(null, [SHORT_LETTER])).failure).toBeNull();
    } finally {
      forget();
    }
  });
});

test('what fails between two scenarios belongs to neither', async () => {
  expect((await performing(null, [SHORT_LETTER])).failure).toBeNull();
  expect(() => crash(false, 'nobody plays')).toThrow('nobody plays');
  expect((await performing(null, [SHORT_LETTER])).failure).toBeNull();
});

test('every target states the claim once', () => {
  const target = mailboxTarget(null);
  expect(
    target.invariants.filter(({ id }) => id === NOTHING_FAILS_UNSEEN.id)
  ).toEqual([NOTHING_FAILS_UNSEEN]);
  expect(catalogProblems(target)).toEqual([]);
});
