import type { JsonValue } from '@platform/test-runtime-shared/json';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import { createRng } from '@platform/test-runtime-shared/rng';
import type { Arbitrary } from 'fast-check';
import fc from 'fast-check';
import { requireSupport } from './replay';
import type { ScenarioSetup, ScenarioStep } from './scenario';
import type { SystemCatalog, SystemDefinition } from './system-definition';
import {
  catalogOf,
  commandsOf,
  ELAPSE,
  unclaimedProperties,
} from './system-definition';
import { playSystem } from './system-execution';
import type { SystemScript } from './system-script';
import { openScript } from './system-script';
import type { SystemSession } from './system-session';
import { proposeStep, takeStep } from './system-session';
import type { ScenarioSession, ScenarioTarget } from './target';
import { ANY_START } from './target';
import type { Fidelity } from './taxonomy';
import { FIDELITIES } from './taxonomy';

const INPUT_DRAWS = fc.noShrink(fc.nat({ max: 0x7fffffff }));

function fidelitiesOf<S>(definition: SystemDefinition<S>): readonly Fidelity[] {
  const { runtimes } = definition;
  if (runtimes === undefined) return ['in-process'];
  return FIDELITIES.filter((fidelity) => runtimes[fidelity] !== undefined);
}

function inputsOf<S>(definition: SystemDefinition<S>): Arbitrary<JsonValue> {
  if (definition.inputs !== undefined) return definition.inputs;
  const sample = definition.system.sample?.();
  if (sample === undefined) return fc.constant(null);
  return INPUT_DRAWS.map((draw) => assertJsonValue(sample(createRng(draw))));
}

function acceptance<S>({
  actions,
  definition,
}: SystemCatalog<S>): (step: ScenarioStep) => boolean {
  return (step) => {
    if (step.action === ELAPSE)
      return (
        step.args.length === 1 &&
        typeof step.args[0] === 'number' &&
        Number.isSafeInteger(step.args[0]) &&
        step.args[0] >= 0
      );
    const commands = commandsOf(step);
    return (
      commands.length > 0 &&
      commands.every(
        (command) =>
          actions.has(command.action) && (definition.accepts?.(command) ?? true)
      )
    );
  };
}

function awaits<S>({ timeline }: SystemSession<S>, fault: string): boolean {
  const injected = timeline.findLastIndex(({ action }) => action === fault);
  if (injected === -1) return false;
  const since = timeline.slice(injected).flatMap(({ sites }) => {
    const met = sites?.[fault];
    return met === undefined ? [] : [met];
  });
  return since.length > 0 && !since.flat().some(({ fired }) => fired);
}

function controls<S>(session: SystemSession<S>): ScenarioSession {
  return {
    awaits: (fault) => awaits(session, fault),
    resumeSampling: () => session.handle.internal.session.resumeSampling?.(),
    propose: (names, rng) => proposeStep(session, names, rng),
    perform: (step, options) => {
      const run = () => takeStep(session, step);
      if (!options?.seededNetwork) return run();
      const sample = session.handle.internal.session.withSeededNetwork;
      if (!sample)
        throw new Error('a network injection requires virtual delivery');
      return sample(run);
    },
    skip: () => {
      session.tally.skipped += 1;
    },
  };
}

export type SystemTarget<S> = ScenarioTarget & {
  readonly open: (setup: ScenarioSetup) => Promise<SystemScript<S>>;
};

export function systemTarget<S>(
  definition: SystemDefinition<S>
): SystemTarget<S> {
  const unclaimed = unclaimedProperties(definition);
  if (unclaimed.length > 0)
    throw new Error(
      `${definition.id}: declare an invariant for ${unclaimed.join(', ')}`
    );
  const catalog = catalogOf(definition);
  const target: SystemTarget<S> = {
    id: definition.id,
    title: definition.title,
    domain: definition.domain,
    sources: definition.sources,
    system: definition.system.name,
    mechanisms: definition.mechanisms,
    fidelities: fidelitiesOf(definition),
    gaps: definition.gaps ?? {},
    simulated: true,
    simulation: definition.simulation,
    invariants: catalog.definition.invariants.map(
      ({ property: _property, match: _match, check: _check, ...spec }) => spec
    ),
    actions: [...catalog.specs.values()].filter(
      ({ name }) => catalog.actions.get(name)?.pool
    ),
    inputs: inputsOf(definition),
    accepts: acceptance(catalog),
    networks: definition.networks ?? {},
    elapse: definition.elapse ?? null,
    starts: definition.starts ?? ANY_START,
    maxSteps: definition.maxSteps,
    open: async (setup) => {
      requireSupport(target, { ...setup, steps: [] });
      return openScript(catalog, setup);
    },
    play: (setup, drive, limits) =>
      playSystem({
        catalog,
        setup,
        limits,
        drive: (session) => drive(controls(session)),
      }),
  };
  return target;
}
