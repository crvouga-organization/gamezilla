import type { ScenarioOutcome } from '@pkgs/deterministic-scenario-shared-ts/outcome';
import type { ScenarioReplay } from '@pkgs/deterministic-scenario-shared-ts/replay';
import {
  REPLAY_VERSION,
  scenarioReplay,
} from '@pkgs/deterministic-scenario-shared-ts/replay';
import type { Scenario } from '@pkgs/deterministic-scenario-shared-ts/scenario';
import type { JsonValue } from '@pkgs/harness-root-shared-ts/json';
import { assertJsonValue } from '@pkgs/harness-root-shared-ts/json';
import fc from 'fast-check';
import type { FindingKind } from './classify';
import type { ExploratoryFinding } from './exploratory-finding';
import { actorsOf } from './minimize';
import { hasCredential, sanitize } from './sanitize';

export const FINDING_SCHEMA = 'gamezilla.exploratory-finding';
export const FINDING_VERSION = 1;

export type Provenance = {
  readonly sha: string;
  readonly at: string;
  readonly campaign: string;
  readonly runtime: string;
  readonly synthetic: boolean;
};

export type ClassificationRecord = {
  readonly at: string;
  readonly finding: FindingKind;
  readonly by: string;
  readonly reasons: readonly string[];
};

export type ExploratoryFindingArtifact = {
  readonly schema: typeof FINDING_SCHEMA;
  readonly version: typeof FINDING_VERSION;
  readonly replay: ScenarioReplay;
  readonly original: Scenario;
  readonly report: JsonValue;
  readonly history: readonly ClassificationRecord[];
};

const TIMELINE_LIMIT = 60;
const TRACE_LIMIT = 30;
const TEXT_LIMIT = 2_000;

function bounded(value: unknown, limit = TEXT_LIMIT): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return sanitize(text ?? 'undefined').slice(0, limit);
}

function timelineOf(outcome: ScenarioOutcome): JsonValue {
  return outcome.timeline.slice(-TIMELINE_LIMIT).map((entry) => ({
    step: entry.step,
    action: entry.action,
    args: bounded(entry.args, 400),
    fromMs: entry.fromMs,
    toMs: entry.toMs,
    changed: [...entry.changed],
  }));
}

function faultsOf({ target, minimized }: ExploratoryFinding): JsonValue {
  const faults = new Map(
    target.actions.flatMap(({ name, fault }) =>
      fault === null ? [] : [[name, fault] as const]
    )
  );
  return minimized.timeline.flatMap(({ step, action }) => {
    const fault = faults.get(action);
    return fault === undefined
      ? []
      : [{ step, action, fault: fault.fault, boundary: fault.boundary }];
  });
}

function reportOf(
  finding: ExploratoryFinding,
  provenance: Provenance
): JsonValue {
  const { target, invariant, failure, minimized, discovery } = finding;
  return assertJsonValue({
    provenance: { ...provenance },
    versions: {
      finding: FINDING_VERSION,
      replay: REPLAY_VERSION,
      fastCheck: fc.__version,
      runtime: provenance.runtime,
    },
    discovery: { ...discovery },
    target: target.id,
    title: target.title,
    domain: invariant?.domain ?? target.domain,
    mechanisms:
      discovery.strategy === 'cross-fidelity'
        ? [...target.mechanisms, 'cross-fidelity']
        : [...target.mechanisms],
    simulation: target.simulation,
    sources: [...target.sources],
    invariant:
      invariant === null ? null : { ...invariant, needs: [...invariant.needs] },
    failure: {
      ...failure,
      message: bounded(failure.message),
      frames: failure.frames.map((frame) => bounded(frame, 300)),
    },
    expected: invariant?.contract ?? 'The scenario finishes without an error.',
    actual: bounded(failure.message),
    actors: [...actorsOf(minimized.scenario.steps)],
    timeline: timelineOf(minimized),
    faults: faultsOf(finding),
    observed: bounded(minimized.observed),
    logs: minimized.trace
      .slice(-TRACE_LIMIT)
      .map((entry) => bounded(entry, 300)),
    minimization: {
      ...finding.minimization,
      originalSteps: finding.original.scenario.steps.length,
      steps: minimized.scenario.steps.length,
    },
    confirmation: { ...finding.confirmation },
    classification: {
      ...finding.classification,
      reasons: [...finding.classification.reasons],
    },
  });
}

export function findingArtifact(
  finding: ExploratoryFinding,
  provenance: Provenance
): ExploratoryFindingArtifact {
  const { minimized, original, classification } = finding;
  if (hasCredential(JSON.stringify([minimized.scenario, original.scenario])))
    throw new Error(
      `${finding.target.id}: the recorded scenario looks like it holds a credential, so it is not published`
    );
  return {
    schema: FINDING_SCHEMA,
    version: FINDING_VERSION,
    replay: scenarioReplay(minimized.scenario, finding.failure.fingerprint),
    original: original.scenario,
    report: reportOf(finding, provenance),
    history: [
      {
        at: provenance.at,
        finding: classification.finding,
        by: provenance.campaign,
        reasons: classification.reasons,
      },
    ],
  };
}
