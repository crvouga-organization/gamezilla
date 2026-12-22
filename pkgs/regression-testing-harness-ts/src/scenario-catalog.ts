import { scenarioId } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import type {
  FaultSpec,
  GapsByFidelity,
  InvariantSpec,
  ScenarioTarget,
} from '@pkgs/deterministic-scenario-shared-ts/target';
import type { Fidelity } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import type { RegressionCase } from './regression-case';
import { activeRegressions } from './regression-replay';

export const CATALOG_SCHEMA = 'scenario-catalog';
export const CATALOG_VERSION = 1;

export type CatalogedTarget = {
  readonly title: string;
  readonly domain: string;
  readonly system: string | null;
  readonly sources: readonly string[];
  readonly mechanisms: readonly string[];
  readonly fidelities: readonly Fidelity[];
  readonly gaps: GapsByFidelity;
  readonly simulation: string;
  readonly networks: readonly string[];
  readonly actions: readonly string[];
  readonly faults: readonly string[];
  readonly invariants: readonly string[];
};

export type CatalogedInvariant = {
  readonly contract: string;
  readonly domain: string;
  readonly guarantee: string;
  readonly scope: string;
  readonly timing: string;
  readonly severity: string;
  readonly evidence: string;
  readonly basis: string;
  readonly needs: readonly string[];
  readonly trust: string;
};

export type CatalogedFault = {
  readonly action: string;
  readonly fault: string;
  readonly boundary: string;
  readonly level: string;
  readonly contract: string;
};

export type CatalogedRegression = {
  readonly target: string;
  readonly invariant: string | null;
  readonly replays: string;
  readonly minimumSteps: number;
};

export type ScenarioCatalog = {
  readonly schema: typeof CATALOG_SCHEMA;
  readonly version: typeof CATALOG_VERSION;
  readonly targets: Readonly<Record<string, CatalogedTarget>>;
  readonly invariants: Readonly<Record<string, CatalogedInvariant>>;
  readonly faults: readonly CatalogedFault[];
  readonly regressions: Readonly<Record<string, CatalogedRegression>>;
};

function byId<T>(
  entries: readonly (readonly [string, T])[]
): Readonly<Record<string, T>> {
  return Object.fromEntries(
    entries.toSorted(([left], [right]) => (left < right ? -1 : 1))
  );
}

function describeTarget(target: ScenarioTarget): CatalogedTarget {
  return {
    title: target.title,
    domain: target.domain,
    system: target.system,
    sources: target.sources,
    mechanisms: target.mechanisms,
    fidelities: target.fidelities,
    gaps: target.gaps,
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
  contract,
  domain,
  guarantee,
  scope,
  timing,
  severity,
  evidence,
  basis,
  needs,
  trust,
}: InvariantSpec): CatalogedInvariant {
  return {
    contract,
    domain,
    guarantee,
    scope,
    timing,
    severity,
    evidence,
    basis,
    needs,
    trust,
  };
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
): ScenarioCatalog['regressions'] {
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

export function scenarioCatalog(
  targets: readonly ScenarioTarget[],
  corpus: readonly RegressionCase[]
): ScenarioCatalog {
  return {
    schema: CATALOG_SCHEMA,
    version: CATALOG_VERSION,
    targets: byId(targets.map((target) => [target.id, describeTarget(target)])),
    invariants: byId(
      targets.flatMap(({ invariants }) =>
        invariants.map(
          (invariant) => [invariant.id, describeInvariant(invariant)] as const
        )
      )
    ),
    faults: describeFaults(targets),
    regressions: catalogedRegressions(corpus),
  };
}

export function catalogConflicts(
  catalogs: readonly Pick<ScenarioCatalog, 'targets' | 'invariants'>[]
): readonly string[] {
  const targets = Map.groupBy(
    catalogs.flatMap((catalog) => Object.keys(catalog.targets)),
    (id) => id
  );
  const claims = Map.groupBy(
    catalogs.flatMap(({ invariants }) => Object.entries(invariants)),
    ([id]) => id
  );
  return [
    ...[...targets].flatMap(([id, same]) =>
      same.length > 1 ? [`${id} names ${String(same.length)} targets`] : []
    ),
    ...[...claims].flatMap(([id, same]) =>
      new Set(same.map(([, { contract, timing }]) => `${timing} ${contract}`))
        .size > 1
        ? [`invariant ${id} means different things on different targets`]
        : []
    ),
  ];
}
