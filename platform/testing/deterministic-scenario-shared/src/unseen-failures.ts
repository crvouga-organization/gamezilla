import { observeCrashes } from '@platform/assert-shared/crash-observer';
import { hearStrayErrors } from '@platform/test-runtime-shared/stray-errors';
import { causesOf, JudgedError } from './failure';
import type { InvariantSpec } from './target';

export type Explained = {
  readonly error: unknown;
  readonly symptom?: unknown;
};

export type UnseenFailures = {
  readonly check: () => void;
  readonly explain: (symptom: unknown) => Promise<Explained>;
  readonly settle: () => Promise<void>;
  readonly stop: () => void;
};

export const NOTHING_FAILS_UNSEEN: InvariantSpec = {
  id: 'code.nothing-fails-unseen',
  contract:
    'No assertion fails, no promise is rejected unheard and no error escapes a callback, even when other code hides it.',
  domain: 'recovery',
  guarantee: 'safety',
  scope: 'all code that runs from opening the system to closing it',
  timing: 'step',
  severity: 'critical',
  evidence: 'the error and where it was thrown',
  basis: 'platform/ui/ui-recovery-client/src/recovery.ts',
  needs: [],
  trust: 'proven',
};

const nothingFailsUnseen = (error: unknown): JudgedError =>
  new JudgedError(
    `invariant ${NOTHING_FAILS_UNSEEN.id} is broken`,
    { kind: 'crash', invariant: NOTHING_FAILS_UNSEEN.id },
    error
  );

function isTheSame(one: unknown, other: unknown): boolean {
  if (one === other) return true;
  return (
    one instanceof Error &&
    other instanceof Error &&
    one.name === other.name &&
    one.message === other.message
  );
}

const tells = (symptom: unknown, error: unknown): boolean =>
  causesOf(symptom).some((cause) => isTheSame(cause, error));

export function watchUnseenFailures(): UnseenFailures {
  const failures: { readonly error: unknown }[] = [];
  const hear = (error: unknown): void => {
    failures.push({ error });
  };
  const stopObserving = observeCrashes(hear);
  const strays = hearStrayErrors(hear);
  return {
    check: () => {
      const [first] = failures;
      if (first !== undefined) throw nothingFailsUnseen(first.error);
    },
    explain: async (symptom) => {
      await strays.settle();
      const [first] = failures;
      return first === undefined || tells(symptom, first.error)
        ? { error: symptom }
        : { error: nothingFailsUnseen(first.error), symptom };
    },
    settle: strays.settle,
    stop: () => {
      stopObserving();
      strays.stop();
    },
  };
}
