import type { Moment } from '@platform/test-runtime-shared/runtime-types';
import type { ScenarioOutcome } from './outcome';
import type { Scenario } from './scenario';
import { commandsOf } from './system-definition';
import type { FidelityGaps, ScenarioTarget } from './target';
import type { Fidelity } from './taxonomy';

export type RunsAtFidelities = Pick<
  ScenarioTarget,
  'id' | 'fidelities' | 'gaps'
>;

export type ScenarioResult = Pick<
  ScenarioOutcome,
  'scenario' | 'failure' | 'commands' | 'unsupported'
>;

const A_REAL_CLOCK =
  'another date or time zone: only a simulated clock starts there';

function outOfTime(
  { startsAt, zone }: Moment,
  fidelity: Fidelity
): readonly string[] {
  const isMoved = startsAt !== undefined || zone !== undefined;
  return isMoved && fidelity !== 'in-process' ? [A_REAL_CLOCK] : [];
}

export function missingAt(
  { id, fidelities, gaps }: RunsAtFidelities,
  { steps, network, ...moment }: Pick<Scenario, 'steps' | 'network'> & Moment,
  fidelity: Fidelity
): readonly string[] {
  if (!fidelities.includes(fidelity))
    return [`${id} does not run ${fidelity}; it runs ${fidelities.join(', ')}`];
  const missing = gaps[fidelity];
  if (missing === undefined) return outOfTime(moment, fidelity);
  const commands = new Set(
    steps.flatMap(commandsOf).map(({ action }) => action)
  );
  const untouchable = [...commands].flatMap((name) => {
    const reason = missing.actions[name];
    return reason === undefined ? [] : [`${name}: ${reason}`];
  });
  return [
    ...untouchable,
    ...(network === null || missing.network === null
      ? []
      : [`network faults: ${missing.network}`]),
    ...outOfTime(moment, fidelity),
  ];
}

export function unseenAt(
  { gaps }: RunsAtFidelities,
  invariant: string | null,
  fidelity: Fidelity
): string | null {
  if (invariant === null) return null;
  const reason = gaps[fidelity]?.observations[invariant];
  return reason === undefined ? null : `${invariant}: ${reason}`;
}

export function isNoise(
  error: unknown,
  gaps: FidelityGaps | undefined
): boolean {
  return error instanceof Error && gaps?.noise[error.name] !== undefined;
}

export function doubtAbout(
  { gaps }: RunsAtFidelities,
  { scenario: { fidelity }, failure }: ScenarioResult
): string | null {
  if (fidelity === 'in-process' || failure === null) return null;
  const noise = gaps[fidelity]?.noise[failure.errorName];
  if (noise !== undefined) return `${failure.errorName}: ${noise}`;
  if (failure.phase === 'open')
    return `the scenario could not start: ${failure.message}`;
  switch (failure.kind) {
    case 'invariant':
      return null;
    case 'stalled':
      return `it took too long, which says more about this machine than about the scenario: ${failure.message}`;
    case 'crash':
    case 'generator':
    case 'nondeterminism':
      return `the run itself failed before a contract was judged: ${failure.message}`;
  }
}
