import type { JsonValue } from '@pkgs/harness-root-shared-ts/json';
import { assertJsonValue } from '@pkgs/harness-root-shared-ts/json';
import { createRng } from '@pkgs/harness-root-shared-ts/rng';
import type { Arbitrary } from 'fast-check';
import fc from 'fast-check';
import type { ScenarioStep } from './scenario';
import type { SystemDefinition } from './system-definition';
import {
  branchesOf,
  catalogOf,
  ELAPSE,
  TOGETHER,
  unclaimedProperties,
} from './system-definition';
import { playSystem } from './system-execution';
import type { SystemSession } from './system-session';
import { proposeStep, takeStep } from './system-session';
import type { ScenarioSession, ScenarioTarget } from './target';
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
  accepts,
}: SystemDefinition<S>): (step: ScenarioStep) => boolean {
  if (accepts === undefined) return () => true;
  return (step) => {
    if (step.action === ELAPSE) return true;
    return step.action === TOGETHER
      ? branchesOf(step.args).every(accepts)
      : accepts(step);
  };
}

function controls<S>(session: SystemSession<S>): ScenarioSession {
  return {
    propose: (names, rng) => proposeStep(session, names, rng),
    perform: (step) => takeStep(session, step),
    skip: () => {
      session.tally.skipped += 1;
    },
  };
}

export function systemTarget<S>(
  definition: SystemDefinition<S>
): ScenarioTarget {
  const unclaimed = unclaimedProperties(definition);
  if (unclaimed.length > 0)
    throw new Error(
      `${definition.id}: declare an invariant for ${unclaimed.join(', ')}`
    );
  const catalog = catalogOf(definition);
  return {
    id: definition.id,
    title: definition.title,
    domain: definition.domain,
    sources: definition.sources,
    system: definition.system.name,
    mechanisms: definition.mechanisms,
    fidelities: fidelitiesOf(definition),
    simulated: true,
    simulation: definition.simulation,
    invariants: definition.invariants.map(
      ({ property: _property, match: _match, check: _check, ...spec }) => spec
    ),
    actions: [...catalog.specs.values()],
    inputs: inputsOf(definition),
    accepts: acceptance(definition),
    networks: definition.networks ?? {},
    elapse: definition.elapse ?? null,
    maxSteps: definition.maxSteps,
    play: (setup, drive, limits) =>
      playSystem({
        catalog,
        setup,
        limits,
        drive: (session) => drive(controls(session)),
      }),
  };
}
