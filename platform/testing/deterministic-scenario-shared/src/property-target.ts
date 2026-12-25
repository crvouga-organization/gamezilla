import type { Awaitable } from '@platform/test-runtime-shared/awaitable';
import { NO_DECISIONS } from '@platform/test-runtime-shared/decisions';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Arbitrary } from 'fast-check';
import type { ScenarioFailure } from './failure';
import { describeFailure } from './failure';
import { withinLimits } from './limits';
import type { ScenarioOutcome } from './outcome';
import { IncompatibleReplay } from './replay';
import type { ScenarioSetup } from './scenario';
import type { ExecutionLimits, InvariantSpec, ScenarioTarget } from './target';
import { familyOf } from './target';
import type { Domain, Mechanism } from './taxonomy';

export type PropertyInvariant<T> = InvariantSpec & {
  readonly check: (input: T) => Awaitable<void>;
};

export type PropertyDefinition<T extends JsonValue> = {
  readonly id: string;
  readonly title: string;
  readonly domain: Domain;
  readonly sources: readonly string[];
  readonly mechanisms: readonly Mechanism[];
  readonly input: Arbitrary<T>;
  readonly isInput: (value: JsonValue) => value is T;
  readonly invariants: readonly PropertyInvariant<T>[];
  readonly features?: (input: T) => readonly string[];
};

type Evaluation = {
  readonly checks: Readonly<Record<string, number>>;
  readonly failure: ScenarioFailure | null;
};

async function evaluate<T extends JsonValue>(
  definition: PropertyDefinition<T>,
  input: T,
  limits: ExecutionLimits | null
): Promise<Evaluation> {
  const checks: Record<string, number> = {};
  for (const [step, invariant] of definition.invariants.entries()) {
    checks[invariant.id] = 1;
    try {
      await withinLimits(limits, invariant.id, async () => {
        await invariant.check(input);
      });
    } catch (error) {
      const failure = describeFailure({
        family: familyOf(definition.id),
        kind: 'invariant',
        invariant: invariant.id,
        error,
        site: { phase: 'steps', step, action: null, virtualMs: 0 },
      });
      return { checks, failure };
    }
  }
  return { checks, failure: null };
}

async function playInput<T extends JsonValue>(
  definition: PropertyDefinition<T>,
  setup: ScenarioSetup,
  limits: ExecutionLimits | null
): Promise<ScenarioOutcome> {
  const { input } = setup;
  if (!definition.isInput(input))
    throw new IncompatibleReplay(
      `${definition.id} no longer accepts this input format`
    );
  const { checks, failure } = await evaluate(definition, input, limits);
  return {
    scenario: {
      target: definition.id,
      fidelity: 'in-process',
      seed: setup.seed,
      input,
      network: null,
      steps: [],
      decisions: null,
    },
    failure,
    decisions: NO_DECISIONS,
    timeline: [],
    trace: [],
    observed: null,
    features: [
      ...(definition.features?.(input) ?? []),
      ...Object.keys(checks).map((id) => `inv:${id}`),
    ],
    checks,
    commands: { applied: 1, skipped: 0, idle: 0 },
    virtualMs: 0,
    starvedAdvances: 0,
  };
}

export function propertyTarget<T extends JsonValue>(
  definition: PropertyDefinition<T>
): ScenarioTarget {
  return {
    id: definition.id,
    title: definition.title,
    domain: definition.domain,
    sources: definition.sources,
    system: null,
    mechanisms: definition.mechanisms,
    fidelities: ['in-process'],
    gaps: {},
    simulated: false,
    simulation: '',
    invariants: definition.invariants.map(({ check: _check, ...spec }) => spec),
    actions: [],
    inputs: definition.input,
    accepts: () => false,
    networks: {},
    elapse: null,
    maxSteps: 1,
    play: async (setup, _drive, limits) => playInput(definition, setup, limits),
  };
}
