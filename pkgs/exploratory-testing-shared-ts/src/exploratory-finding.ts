import type { ScenarioFailure } from '@pkgs/deterministic-scenario-shared-ts/failure';
import type { ScenarioOutcome } from '@pkgs/deterministic-scenario-shared-ts/outcome';
import type {
  InvariantSpec,
  ScenarioTarget,
} from '@pkgs/deterministic-scenario-shared-ts/target';
import type { Classification } from './classify';
import type { Confirmation } from './confirm';
import type { ExplorationStrategy } from './strategies';

export type Discovery = {
  readonly strategy: ExplorationStrategy | 'cross-fidelity';
  readonly seed: number;
  readonly replayPath: string | null;
  readonly shrinks: number;
};

export type Minimization = {
  readonly replays: number;
  readonly exhausted: boolean;
};

export type ExploratoryFinding = {
  readonly target: ScenarioTarget;
  readonly invariant: InvariantSpec | null;
  readonly failure: ScenarioFailure;
  readonly discovery: Discovery;
  readonly original: ScenarioOutcome;
  readonly minimized: ScenarioOutcome;
  readonly minimization: Minimization;
  readonly confirmation: Confirmation;
  readonly classification: Classification;
};

export function invariantOf(
  target: ScenarioTarget,
  failure: ScenarioFailure
): InvariantSpec | null {
  return target.invariants.find(({ id }) => id === failure.invariant) ?? null;
}
