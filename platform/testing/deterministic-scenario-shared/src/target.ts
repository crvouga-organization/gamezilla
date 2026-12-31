import type { Timers } from '@platform/clock-shared/types';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { NetworkFaults } from '@platform/test-runtime-shared/network-state';
import type { Rng } from '@platform/test-runtime-shared/rng';
import type { Capability } from '@platform/test-runtime-shared/runtime-types';
import type { Arbitrary } from 'fast-check';
import type { ScenarioOutcome } from './outcome';
import type { ScenarioSetup, ScenarioStep } from './scenario';
import type {
  Domain,
  FaultKind,
  FaultLevel,
  Fidelity,
  Guarantee,
  Mechanism,
  Severity,
} from './taxonomy';

export type InvariantTiming = 'step' | 'settled' | 'closed';

export type InvariantSpec = {
  readonly id: string;
  readonly contract: string;
  readonly domain: Domain;
  readonly guarantee: Guarantee;
  readonly scope: string;
  readonly timing: InvariantTiming;
  readonly severity: Severity;
  readonly evidence: string;
  readonly basis: string;
  readonly needs: readonly Capability[];
  readonly trust: 'proven' | 'provisional';
};

export type FaultSpec = {
  readonly fault: FaultKind;
  readonly boundary: string;
  readonly level: Exclude<FaultLevel, 'none'>;
  readonly contract: string;
};

export type ActionSpec = {
  readonly name: string;
  readonly fault: FaultSpec | null;
  readonly overlaps: boolean;
};

export type ExecutionLimits = {
  readonly timers: Timers;
  readonly stallMs: number;
};

export type NetworkProfiles = Partial<
  Readonly<Record<FaultLevel, readonly NetworkFaults[]>>
>;

export type ElapseRange = { readonly minMs: number; readonly maxMs: number };

export type StartRange = {
  readonly firstMs: number;
  readonly lastMs: number;
  readonly mostly?: 'soon' | 'anywhere';
};

export const ANY_START: StartRange = {
  firstMs: Date.UTC(2026, 11, 1),
  lastMs: Date.UTC(2032, 11, 1),
};

export type FidelityGaps = {
  readonly actions: Readonly<Record<string, string>>;
  readonly observations: Readonly<Record<string, string>>;
  readonly noise: Readonly<Record<string, string>>;
  readonly network: string | null;
  readonly time: string | null;
};

export type GapsByFidelity = Partial<Readonly<Record<Fidelity, FidelityGaps>>>;

export type ScenarioSession = {
  readonly resumeSampling: () => void;
  readonly propose: (
    names: readonly string[],
    rng: Rng
  ) => Promise<ScenarioStep | null>;
  readonly perform: (
    step: ScenarioStep,
    options?: { readonly seededNetwork?: boolean }
  ) => Promise<boolean>;
  readonly skip: () => void;
  readonly awaits: (fault: string) => boolean;
};

type ScenarioDriver = (session: ScenarioSession) => Promise<void>;

export type ScenarioTarget = {
  readonly id: string;
  readonly title: string;
  readonly domain: Domain;
  readonly sources: readonly string[];
  readonly system: string | null;
  readonly mechanisms: readonly Mechanism[];
  readonly fidelities: readonly Fidelity[];
  readonly gaps: GapsByFidelity;
  readonly simulated: boolean;
  readonly simulation: string;
  readonly invariants: readonly InvariantSpec[];
  readonly actions: readonly ActionSpec[];
  readonly inputs: Arbitrary<JsonValue>;
  readonly accepts: (step: ScenarioStep) => boolean;
  readonly networks: NetworkProfiles;
  readonly elapse: ElapseRange | null;
  readonly starts: StartRange | null;
  readonly maxSteps: number;
  readonly play: (
    setup: ScenarioSetup,
    drive: ScenarioDriver,
    limits: ExecutionLimits | null
  ) => Promise<ScenarioOutcome>;
};

export function familyOf(targetId: string): string {
  return targetId.split('@')[0] ?? targetId;
}

function invariantProblems({
  id: targetId,
  invariants,
}: ScenarioTarget): readonly string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const invariant of invariants) {
    if (ids.has(invariant.id))
      problems.push(`${targetId}: invariant ${invariant.id} is listed twice`);
    ids.add(invariant.id);
    for (const field of ['contract', 'scope', 'evidence', 'basis'] as const)
      if (invariant[field].trim().length === 0)
        problems.push(`${targetId}: ${invariant.id} states no ${field}`);
  }
  if (invariants.length === 0)
    problems.push(`${targetId}: a target needs at least one invariant`);
  return problems;
}

function gapProblems({
  id,
  gaps,
  fidelities,
  actions,
  invariants,
}: ScenarioTarget): readonly string[] {
  const commands = new Set(actions.map(({ name }) => name));
  const claims = new Set(invariants.map((invariant) => invariant.id));
  return Object.entries(gaps).flatMap(([fidelity, missing]) => [
    ...(fidelities.some((known) => known === fidelity)
      ? []
      : [`${id}: it lists gaps at ${fidelity} but does not run there`]),
    ...Object.keys(missing.actions)
      .filter((name) => !commands.has(name))
      .map((name) => `${id}: ${fidelity} misses ${name}, which is no command`),
    ...Object.keys(missing.observations)
      .filter((name) => !claims.has(name))
      .map(
        (name) => `${id}: ${fidelity} cannot see ${name}, which is no invariant`
      ),
  ]);
}

export function catalogProblems(target: ScenarioTarget): readonly string[] {
  const problems = [...invariantProblems(target), ...gapProblems(target)];
  if (target.sources.length === 0)
    problems.push(`${target.id}: name the packages this target exercises`);
  if (
    target.actions.length > 0 &&
    target.actions.every(({ fault }) => fault !== null)
  )
    problems.push(`${target.id}: a target needs an action that is no fault`);
  if (target.simulated && target.simulation.trim().length === 0)
    problems.push(`${target.id}: describe what the simulation leaves out`);
  return problems;
}
