import { scenarioId } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import type {
  FaultSpec,
  InvariantSpec,
  ScenarioTarget,
} from '@pkgs/deterministic-scenario-shared-ts/target';
import type { RegressionCase } from '@pkgs/regression-testing-harness-ts/regression-case';
import { activeRegressions } from '@pkgs/regression-testing-harness-ts/regression-replay';
import * as z from 'zod';

export const CATALOG_SCHEMA = 'gamezilla.scenario-catalog';
export const CATALOG_VERSION = 1;

const TARGET = z.object({
  title: z.string(),
  domain: z.string(),
  system: z.string().nullable(),
  sources: z.array(z.string()),
  mechanisms: z.array(z.string()),
  fidelities: z.array(z.string()),
  simulation: z.string(),
  networks: z.array(z.string()),
  actions: z.array(z.string()),
  faults: z.array(z.string()),
  invariants: z.array(z.string()),
});

const INVARIANT = z.object({
  contract: z.string(),
  domain: z.string(),
  guarantee: z.string(),
  scope: z.string(),
  timing: z.string(),
  severity: z.string(),
  evidence: z.string(),
  basis: z.string(),
  needs: z.array(z.string()),
  trust: z.string(),
});

const FAULT = z.object({
  action: z.string(),
  fault: z.string(),
  boundary: z.string(),
  level: z.string(),
  contract: z.string(),
});

const REGRESSION = z.object({
  target: z.string(),
  invariant: z.string().nullable(),
  replays: z.string(),
  minimumSteps: z.int().nonnegative(),
});

const CATALOG = z.object({
  schema: z.literal(CATALOG_SCHEMA),
  version: z.literal(CATALOG_VERSION),
  group: z.string(),
  targets: z.record(z.string(), TARGET),
  invariants: z.record(z.string(), INVARIANT),
  faults: z.array(FAULT),
  regressions: z.record(z.string(), REGRESSION),
});

export type GroupCatalog = z.infer<typeof CATALOG>;
export type CatalogedFault = z.infer<typeof FAULT>;

export function readGroupCatalog(value: unknown): GroupCatalog {
  return CATALOG.parse(value);
}

function byId<T>(
  entries: readonly (readonly [string, T])[]
): Record<string, T> {
  return Object.fromEntries(
    entries.toSorted(([left], [right]) => (left < right ? -1 : 1))
  );
}

function describeTarget(
  target: ScenarioTarget
): GroupCatalog['targets'][string] {
  return {
    title: target.title,
    domain: target.domain,
    system: target.system,
    sources: [...target.sources],
    mechanisms: [...target.mechanisms],
    fidelities: [...target.fidelities],
    simulation: target.simulation,
    networks: Object.keys(target.networks).sort(),
    actions: target.actions.map(({ name }) => name).sort(),
    faults: target.actions
      .flatMap(({ name, fault }) => (fault === null ? [] : [name]))
      .sort(),
    invariants: target.invariants.map(({ id }) => id).sort(),
  };
}

function describeInvariant({
  id: _id,
  needs,
  ...spec
}: InvariantSpec): GroupCatalog['invariants'][string] {
  return { ...spec, needs: [...needs] };
}

function describeFaults(
  targets: readonly ScenarioTarget[]
): readonly CatalogedFault[] {
  const known = new Map<string, CatalogedFault>();
  const specs = targets.flatMap(({ actions }) =>
    actions.flatMap(({ name, fault }): readonly [string, FaultSpec][] =>
      fault === null ? [] : [[name, fault]]
    )
  );
  for (const [action, { fault, boundary, level, contract }] of specs) {
    const entry = { action, fault, boundary, level, contract };
    known.set(JSON.stringify(entry), entry);
  }
  return [...known]
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(([, entry]) => entry);
}

export function catalogedRegressions(
  corpus: readonly RegressionCase[]
): GroupCatalog['regressions'] {
  return byId(
    activeRegressions(corpus).map(
      ({ id, invariant, minimumSteps, replay: { scenario } }) => [
        id,
        {
          target: scenario.target,
          invariant,
          replays: scenarioId(scenario),
          minimumSteps,
        },
      ]
    )
  );
}

export function groupCatalog(
  group: string,
  targets: readonly ScenarioTarget[],
  corpus: readonly RegressionCase[]
): GroupCatalog {
  return {
    schema: CATALOG_SCHEMA,
    version: CATALOG_VERSION,
    group,
    targets: byId(targets.map((target) => [target.id, describeTarget(target)])),
    invariants: byId(
      targets.flatMap(({ invariants }) =>
        invariants.map(
          (invariant) => [invariant.id, describeInvariant(invariant)] as const
        )
      )
    ),
    faults: [...describeFaults(targets)],
    regressions: catalogedRegressions(corpus),
  };
}
