import type { Awaitable } from '@platform/test-runtime-shared/awaitable';
import { NO_DECISIONS } from '@platform/test-runtime-shared/decisions';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { withinLimits } from '@platform/test-runtime-shared/timers';
import type { Arbitrary } from 'fast-check';
import type { ScenarioFailure, Verdict } from './failure';
import { describeFailure, JudgedError } from './failure';
import type { ScenarioOutcome } from './outcome';
import { IncompatibleReplay } from './replay';
import type { ScenarioSetup } from './scenario';
import type { ExecutionLimits, InvariantSpec, ScenarioTarget } from './target';
import { familyOf } from './target';
import type { Domain, Mechanism } from './taxonomy';
import { NOTHING_FAILS_UNSEEN, watchUnseenFailures } from './unseen-failures';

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

type Check<T> = Pick<PropertyInvariant<T>, 'id' | 'check'>;

function verdictOn(id: string, error: unknown): Verdict {
  return error instanceof JudgedError
    ? error.verdict
    : { kind: 'invariant', invariant: id };
}

async function evaluate<T extends JsonValue>(
  definition: PropertyDefinition<T>,
  input: T,
  limits: ExecutionLimits | null
): Promise<Evaluation> {
  const checks: Record<string, number> = {};
  const unseen = watchUnseenFailures();
  const nothingUnseen: Check<T> = {
    id: NOTHING_FAILS_UNSEEN.id,
    check: async () => {
      await unseen.settle();
      unseen.check();
    },
  };
  try {
    for (const [step, { id, check }] of [
      ...definition.invariants,
      nothingUnseen,
    ].entries()) {
      checks[id] = 1;
      try {
        await withinLimits(limits, id, async () => {
          await check(input);
        });
      } catch (error) {
        const explained = await unseen.explain(error);
        const failure = describeFailure({
          family: familyOf(definition.id),
          ...verdictOn(id, explained.error),
          ...explained,
          site: { phase: 'steps', step, action: null, virtualMs: 0 },
        });
        return { checks, failure };
      }
    }
    return { checks, failure: null };
  } finally {
    unseen.stop();
  }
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
    invariants: [
      NOTHING_FAILS_UNSEEN,
      ...definition.invariants.map(({ check: _check, ...spec }) => spec),
    ],
    actions: [],
    inputs: definition.input,
    accepts: () => false,
    networks: {},
    elapse: null,
    starts: null,
    maxSteps: 1,
    play: async (setup, _drive, limits) => playInput(definition, setup, limits),
  };
}
