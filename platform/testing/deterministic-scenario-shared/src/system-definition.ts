import { assert } from '@platform/assert-shared/singleton';
import type { Awaitable } from '@platform/test-runtime-shared/awaitable';
import type {
  ActionDef,
  CatalogAction,
} from '@platform/test-runtime-shared/effect';
import type { RunEvidence } from '@platform/test-runtime-shared/evidence';
import type {
  FaultSite,
  FaultSites,
} from '@platform/test-runtime-shared/fault-sites';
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
  StartRange,
} from './target';
import type { Domain, Fidelity, Mechanism } from './taxonomy';
import type { UnseenFailures } from './unseen-failures';
import { NOTHING_FAILS_UNSEEN } from './unseen-failures';

export const ELAPSE = 'elapse';
export const TOGETHER = 'together';

export type ScenarioProbe<S> = {
  readonly run: Run<S>;
  readonly surface: S;
  readonly evidence: () => RunEvidence;
  readonly timeline: readonly TimelineEntry[];
  readonly unseen: UnseenFailures;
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
  readonly watchFaults?: (
    surface: S,
    step: ScenarioStep,
    initial: boolean
  ) => () => FaultSites;
  readonly faults?: Readonly<Record<string, FaultSpec>>;
  readonly invariants: readonly SystemInvariant<S>[];
  readonly inputs?: Arbitrary<JsonValue>;
  readonly enabled?: (surface: S, step: ScenarioStep) => boolean;
  readonly accepts?: (step: ScenarioStep) => boolean;
  readonly networks?: NetworkProfiles;
  readonly prepare?: (run: Run<S>) => void | Promise<void>;
  readonly observe?: (surface: S) => Awaitable<Observation>;
  readonly settle?: (probe: ScenarioProbe<S>) => void | Promise<void>;
  readonly elapse?: ElapseRange;
  readonly starts?: StartRange;
  readonly maxSteps: number;
};

type DirectFault = {
  readonly phase?: FaultSite['phase'];
  readonly choices: number | boolean | readonly (readonly JsonValue[])[];
  readonly evidence: unknown;
};

function directSite(
  { choices, phase }: DirectFault,
  placement: 'initial' | 'after'
): FaultSite[] {
  if (!choices) return [];
  const site = { placement, ...(phase && { phase }) };
  if (choices === true) return [{ args: [], ...site }];
  if (typeof choices !== 'number')
    return choices.map((args) => ({ args, ...site }));
  assert.ok(
    Number.isSafeInteger(choices) && choices > 0,
    'positive choice count'
  );
  return [{ args: [], ...site, picks: choices }];
}

type WatchFaults<S> = NonNullable<SystemDefinition<S>['watchFaults']>;

export function combineFaults<S>(
  ...watchers: readonly WatchFaults<S>[]
): WatchFaults<S> {
  return (surface, step, initial) => {
    const finishes = watchers.map((watch) => watch(surface, step, initial));
    return () => {
      const sites: Record<string, readonly FaultSite[]> = {};
      for (const finish of finishes) {
        for (const [name, entries] of Object.entries(finish())) {
          assert.ok(
            !Object.hasOwn(sites, name),
            'a fault action has one monitor',
            { name }
          );
          sites[name] = entries;
        }
      }
      return sites;
    };
  };
}

export function directFaults<S>(
  read: (surface: S) => Readonly<Record<string, DirectFault>>
): WatchFaults<S> {
  return (surface, step, initial) => {
    const before = read(surface);
    return () => {
      const sites: Record<string, FaultSite[]> = {};
      for (const [name, current] of Object.entries(read(surface))) {
        const prior = before[name];
        const records = directSite(current, 'after');
        if (initial && prior) records.push(...directSite(prior, 'initial'));
        if (
          step.action === name &&
          prior &&
          prior.evidence !== current.evidence
        )
          records.push({
            args: step.args,
            fired: true,
            ...(prior.phase && { phase: prior.phase }),
          });
        sites[name] = records;
      }
      return sites;
    };
  };
}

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
  const faults = Object.keys(definition.faults ?? {});
  for (const name of [...faults, ...(definition.overlapping ?? [])])
    if (!names.has(name))
      throw new Error(`${definition.id}: no action is named ${name}`);
  if (faults.length > 0 && !definition.watchFaults)
    throw new Error(
      `${definition.id}: declare watchFaults for ${faults.join(', ')}`
    );
  return {
    definition: {
      ...definition,
      invariants: [
        { ...NOTHING_FAILS_UNSEEN, check: ({ unseen }) => unseen.check() },
        ...definition.invariants,
      ],
    },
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
