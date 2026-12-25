import type { Awaitable } from '@platform/test-runtime-shared/awaitable';
import type {
  ActionDef,
  CatalogAction,
} from '@platform/test-runtime-shared/effect';
import type { RunEvidence } from '@platform/test-runtime-shared/evidence';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { assertJsonValue } from '@platform/test-runtime-shared/json';
import type {
  ActionSlice,
  SystemCore,
} from '@platform/test-runtime-shared/registry';
import {
  getSystemRegistry,
  resolveActions,
} from '@platform/test-runtime-shared/registry';
import type { Run } from '@platform/test-runtime-shared/run-types';
import type { Arbitrary } from 'fast-check';
import type { Observation } from './features';
import type { TimelineEntry } from './outcome';
import type { ScenarioStep } from './scenario';
import type {
  ActionSpec,
  ElapseRange,
  FaultSpec,
  GapsByFidelity,
  InvariantSpec,
  NetworkProfiles,
} from './target';
import type { Domain, Fidelity, Mechanism } from './taxonomy';

export const ELAPSE = 'elapse';
export const TOGETHER = 'together';

export type ScenarioProbe<S> = {
  readonly run: Run<S>;
  readonly surface: S;
  readonly evidence: () => RunEvidence;
  readonly timeline: readonly TimelineEntry[];
};

export type SystemInvariant<S> = InvariantSpec & {
  readonly property?: string;
  readonly match?: string;
  readonly check?: (probe: ScenarioProbe<S>) => void | Promise<void>;
};

export type SystemDefinition<S> = {
  readonly id: string;
  readonly title: string;
  readonly domain: Domain;
  readonly sources: readonly string[];
  readonly mechanisms: readonly Mechanism[];
  readonly simulation: string;
  readonly system: SystemCore<S, unknown>;
  readonly runtimes?: Partial<Readonly<Record<Fidelity, string>>>;
  readonly gaps?: GapsByFidelity;
  readonly actions?: ActionSlice<S>;
  readonly overlapping?: readonly string[];
  readonly faults?: Readonly<Record<string, FaultSpec>>;
  readonly invariants: readonly SystemInvariant<S>[];
  readonly inputs?: Arbitrary<JsonValue>;
  readonly accepts?: (step: ScenarioStep) => boolean;
  readonly networks?: NetworkProfiles;
  readonly prepare?: (run: Run<S>) => void | Promise<void>;
  readonly observe?: (surface: S) => Awaitable<Observation>;
  readonly settle?: (probe: ScenarioProbe<S>) => void | Promise<void>;
  readonly elapse?: ElapseRange;
  readonly maxSteps: number;
};

export type SystemCatalog<S> = {
  readonly definition: SystemDefinition<S>;
  readonly actions: ReadonlyMap<string, CatalogAction<S>>;
  readonly specs: ReadonlyMap<string, ActionSpec>;
};

export function catalogOf<S>(
  definition: SystemDefinition<S>
): SystemCatalog<S> {
  const actions =
    definition.actions === undefined
      ? getSystemRegistry(definition.system).actions
      : resolveActions(definition.system, definition.actions);
  const names = new Set(actions.map(({ name }) => name));
  for (const name of [
    ...Object.keys(definition.faults ?? {}),
    ...(definition.overlapping ?? []),
  ])
    if (!names.has(name))
      throw new Error(`${definition.id}: no action is named ${name}`);
  return {
    definition,
    actions: new Map(actions.map((action) => [action.name, action])),
    specs: new Map(
      actions.map(({ name }) => [
        name,
        {
          name,
          fault: definition.faults?.[name] ?? null,
          overlaps: definition.overlapping?.includes(name) ?? false,
        },
      ])
    ),
  };
}

export function unclaimedProperties<S>(
  definition: SystemDefinition<S>
): readonly string[] {
  const claimed = new Set(
    definition.invariants.flatMap(({ property }) =>
      property === undefined ? [] : [property]
    )
  );
  return getSystemRegistry(definition.system)
    .properties.map(({ name }) => name)
    .filter((name) => !claimed.has(name));
}

export function invariantFor<S>(
  definition: SystemDefinition<S>,
  property: string,
  message: string
): string {
  const claims = definition.invariants.filter(
    (invariant) => invariant.property === property
  );
  const exact = claims.find(
    ({ match }) => match !== undefined && message.includes(match)
  );
  const general = claims.find(({ match }) => match === undefined);
  return (exact ?? general ?? claims[0])?.id ?? property;
}

function branchStep(value: unknown): ScenarioStep {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('action' in value) ||
    typeof value.action !== 'string' ||
    !('args' in value) ||
    !Array.isArray(value.args)
  )
    throw new TypeError('together takes a list of action steps');
  const args: readonly unknown[] = value.args;
  return {
    action: value.action,
    args: args.map((arg) => assertJsonValue(arg)),
  };
}

function branchesOf(args: readonly unknown[]): readonly ScenarioStep[] {
  const [branches] = args;
  if (!Array.isArray(branches))
    throw new TypeError('together takes a list of action steps');
  return branches.map(branchStep);
}

export function commandsOf(step: ScenarioStep): readonly ScenarioStep[] {
  return step.action === TOGETHER ? branchesOf(step.args) : [step];
}

export function overlapping<S>(
  catalog: SystemCatalog<S>
): ActionDef<S, unknown[]> {
  const actionOf = (step: ScenarioStep): CatalogAction<S> => {
    const action = catalog.actions.get(step.action);
    if (action === undefined)
      throw new Error(`together: no action is named ${step.action}`);
    return action;
  };
  return {
    name: TOGETHER,
    act: async (surface, ...args) => {
      const started = branchesOf(args).map(async (step) => {
        await actionOf(step).act(surface, ...step.args);
      });
      const settled = await Promise.allSettled(started);
      const failed = settled.find(({ status }) => status === 'rejected');
      if (failed?.status === 'rejected') throw failed.reason;
    },
  };
}
