import { present } from '@platform/assert-shared/present';
import { assert } from '@platform/assert-shared/singleton';
import type { Action } from '@platform/test-runtime-shared/effect';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import { runNever, runUntil } from '@platform/test-runtime-shared/run';
import type { Run } from '@platform/test-runtime-shared/run-types';
import { isTestInfrastructureFrame, type ScenarioFailure } from './failure';
import type { ScenarioOutcome } from './outcome';
import { IncompatibleReplay, scenarioReplay } from './replay';
import type { ScenarioSetup, ScenarioStep } from './scenario';
import type { SystemCatalog } from './system-definition';
import { ELAPSE } from './system-definition';
import { beginSystem } from './system-execution';
import { takeStep } from './system-session';

export type SystemScript<S> = {
  readonly [Symbol.asyncDispose]: () => Promise<void>;
  readonly read: Run<S>['read'];
  readonly until: Run<S>['until'];
  readonly never: Run<S>['never'];
  readonly apply: <A extends unknown[]>(
    action: Action<S, A>,
    ...args: NoInfer<A>
  ) => Promise<void>;
  readonly advanceTime: (ms: number) => Promise<void>;
  readonly finish: () => Promise<ScenarioOutcome>;
};

const FRAMES_SHOWN = 6;

function wayTo({ kind, frames }: ScenarioFailure): string {
  const own = frames.filter((frame) => !isTestInfrastructureFrame(frame));
  return kind === 'crash' && own.length > 0
    ? `\nThrown at ${own.slice(0, FRAMES_SHOWN).join(', from ')}`
    : '';
}

export class ScenarioError extends Error {
  readonly outcome: ScenarioOutcome;

  constructor(outcome: ScenarioOutcome) {
    const failure = present(outcome.failure, 'a failed scenario');
    const replay = scenarioReplay(outcome.scenario, failure.fingerprint);
    const prefix = failure.kind === 'invariant' ? 'Counterexample: ' : '';
    super(
      `${prefix}${failure.invariant ?? failure.kind} during ${failure.phase}: ${failure.message}${wayTo(failure)}\n${JSON.stringify(replay)}`
    );
    this.name = 'ScenarioError';
    this.outcome = outcome;
  }
}

function authoredStep<S, A extends unknown[]>(
  catalog: SystemCatalog<S>,
  action: Action<S, A>,
  args: A
): ScenarioStep {
  if (catalog.actions.get(action.name) !== action)
    throw new IncompatibleReplay(
      `${action.name} is not registered on ${catalog.definition.id}`
    );
  const step = {
    action: action.name,
    args: args.map((arg) => assertJsonValue(arg)),
  };
  if (catalog.definition.accepts?.(step) === false)
    throw new IncompatibleReplay(`invalid arguments for ${action.name}`);
  return step;
}

function elapsedStep(ms: number): ScenarioStep {
  assert.nonNegativeInteger(
    ms,
    'elapsed milliseconds must be a non-negative integer'
  );
  return { action: ELAPSE, args: [ms] };
}

export async function openScript<S>(
  catalog: SystemCatalog<S>,
  setup: ScenarioSetup
): Promise<SystemScript<S>> {
  const execution = await beginSystem({
    catalog,
    setup,
    limits: null,
    driver: 'script',
  });
  if ('outcome' in execution) throw new ScenarioError(execution.outcome);
  const { session, finish } = execution;
  let ended = false;
  const active = () => assert.ok(!ended, 'the scenario already finished');
  const perform = async (step: ScenarioStep): Promise<void> => {
    active();
    const reason =
      catalog.definition.gaps?.[setup.fidelity]?.actions[step.action];
    if (reason !== undefined)
      throw new IncompatibleReplay(`${step.action}: ${reason}`);
    let performed: boolean;
    try {
      performed = await takeStep(session, step);
    } catch (error) {
      ended = true;
      throw new ScenarioError(await finish({ error }));
    }
    if (!performed) throw new IncompatibleReplay(`${step.action} is disabled`);
  };
  const complete = () => {
    ended = true;
    return finish(null);
  };
  const { scheduler } = session.handle.internal.session;
  const starved = () => scheduler.starvedAdvances();
  const script: SystemScript<S> = {
    until: (read, opts) => runUntil(script, read, starved, opts),
    never: (read, options) => runNever(script, read, options),
    read: (read, ...args) => {
      active();
      return session.handle.run.read(read, ...args);
    },
    apply: async (action, ...args) => {
      await perform(authoredStep(catalog, action, args));
    },
    advanceTime: async (ms) => perform(elapsedStep(ms)),
    finish: complete,
    async [Symbol.asyncDispose]() {
      if (ended) return;
      const outcome = await complete();
      if (outcome.failure !== null) throw new ScenarioError(outcome);
    },
  };
  return script;
}
