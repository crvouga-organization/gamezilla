import { SEVERITIES } from '@pkgs/deterministic-scenario-shared-ts/taxonomy';
import { LABELS, labelFor, labelsIn } from './finding-labels';
import type { ComparedFinding, FindingRecord } from './finding-record';
import { newRecord } from './finding-record';
import { withRecord } from './finding-status';
import { runText } from './issue-markdown';
import type { PublishedFinding } from './published-finding';
import { withComparison } from './reclassify';
import type { IssueChange, TrackedFinding } from './tracked-finding';
import { classificationOf, resolutionOf } from './tracked-finding';

export type Sighting = {
  readonly occurrences: number;
  readonly runs: number;
  readonly lastSeen: string;
  readonly lastSha: string;
};

export type ExplorationRun = {
  readonly sha: string;
  readonly startedAt: string;
  readonly url: string | null;
};

export type FilingRequest = {
  readonly run: ExplorationRun;
  readonly findings: readonly PublishedFinding[];
  readonly sightings: Readonly<Record<string, Sighting>>;
  readonly comparisons: readonly ComparedFinding[];
  readonly tracked: readonly TrackedFinding[];
};

export type NewFinding = {
  readonly finding: PublishedFinding;
  readonly record: FindingRecord;
};

export type HeldFinding = {
  readonly fingerprint: string;
  readonly target: string;
  readonly why: string;
};

export type FilingPlan = {
  readonly create: readonly NewFinding[];
  readonly change: readonly IssueChange[];
  readonly held: readonly HeldFinding[];
};

export const MAX_NEW_PER_RUN = 5;
export const MAX_NEW_PER_TARGET = 2;
export const MAX_OPEN = 20;
const REFRESH_MS = 6 * 3_600_000;
const NOISE_RUNS = 2;
const EXPLORATION = 'Exploratory Testing';

function preferred(findings: readonly PublishedFinding[]): PublishedFinding[] {
  const groups = Map.groupBy(findings, ({ fingerprint }) => fingerprint);
  return [...groups.values()].flatMap((group) =>
    group
      .toSorted(
        (a, b) =>
          b.report.confirmation.reproduced - a.report.confirmation.reproduced ||
          a.report.minimization.steps - b.report.minimization.steps
      )
      .slice(0, 1)
  );
}

function matchFor(
  tracked: readonly TrackedFinding[],
  fingerprint: string
): TrackedFinding | null {
  const matches = tracked.filter(({ record }) =>
    record.fingerprints.includes(fingerprint)
  );
  return (
    matches.find(({ issue }) => issue.state === 'open') ??
    matches.findLast((match) => classificationOf(match) !== 'duplicate') ??
    matches.at(-1) ??
    null
  );
}

function sightingOf(
  { sightings }: FilingRequest,
  record: FindingRecord
): Sighting | null {
  const seen = record.fingerprints.flatMap((id) => sightings[id] ?? []);
  const latest = seen.toSorted((a, b) => (a.lastSeen < b.lastSeen ? 1 : -1))[0];
  if (latest === undefined) return null;
  return {
    ...latest,
    occurrences: seen.reduce((sum, { occurrences }) => sum + occurrences, 0),
    runs: Math.max(...seen.map(({ runs }) => runs)),
  };
}

function seenAgain(
  request: FilingRequest,
  record: FindingRecord
): FindingRecord | null {
  const seen = sightingOf(request, record);
  if (
    seen === null ||
    Date.parse(seen.lastSeen) - Date.parse(record.lastSeen) < REFRESH_MS
  )
    return null;
  return {
    ...record,
    occurrences: Math.max(record.occurrences, seen.occurrences),
    runs: Math.max(record.runs, seen.runs),
    lastSeen: seen.lastSeen,
    lastSha: seen.lastSha,
  };
}

function comparisonOf(
  { comparisons }: FilingRequest,
  { fingerprints, comparison }: FindingRecord
): ComparedFinding | null {
  return (
    comparisons.find(
      ({ fingerprint, at }) =>
        fingerprints.includes(fingerprint) &&
        (comparison === null || Date.parse(at) > Date.parse(comparison.at))
    ) ?? null
  );
}

function updates(request: FilingRequest): readonly IssueChange[] {
  return request.tracked.flatMap(({ issue, record }) => {
    if (issue.state !== 'open') return [];
    const seen = seenAgain(request, record);
    const compared = comparisonOf(request, record);
    if (compared !== null)
      return [
        withComparison(
          { issue, record: seen ?? record },
          compared,
          EXPLORATION
        ),
      ];
    return seen === null
      ? []
      : [
          {
            number: issue.number,
            why: 'seen again',
            body: withRecord(issue.body, seen),
          },
        ];
  });
}

function reopening(
  request: FilingRequest,
  match: TrackedFinding,
  finding: PublishedFinding
): IssueChange {
  const { issue, record } = match;
  const fresh = newRecord(finding);
  const was = resolutionOf(match)?.as ?? 'fixed';
  const next: FindingRecord = {
    ...record,
    replay: fresh.replay ?? record.replay,
    comparison: null,
    reproduction: fresh.reproduction,
    attempts: [...record.attempts, ...fresh.attempts],
    occurrences: record.occurrences + 1,
    runs: record.runs + 1,
    lastSeen: fresh.lastSeen,
    lastSha: fresh.lastSha,
    resolution: null,
    returned: record.returned + (was === 'fixed' ? 1 : 0),
  };
  return {
    number: issue.number,
    why: `came back after it was resolved as ${was}`,
    state: 'open',
    body: withRecord(issue.body, next),
    addLabels: [
      labelFor('reproduction', fresh.reproduction),
      ...(was === 'fixed' ? [LABELS.returned] : []),
    ],
    removeLabels: [
      ...labelsIn(issue.labels, 'resolution'),
      ...labelsIn(issue.labels, 'reproduction'),
    ],
    comment: `Exploratory Testing found this again on \`${fresh.lastSha}\`, after it was resolved as \`${was}\`. The record above now holds the new counterexample. Run: ${runText(request.run.url)}`,
  };
}

type Decision =
  | { readonly kind: 'new' }
  | { readonly kind: 'tracked' }
  | { readonly kind: 'reopen'; readonly match: TrackedFinding }
  | { readonly kind: 'hold'; readonly why: string };

function decideAgain(
  request: FilingRequest,
  match: TrackedFinding,
  finding: PublishedFinding
): Decision {
  const name = `#${String(match.issue.number)}`;
  const resolution = resolutionOf(match);
  if (resolution === null)
    return {
      kind: 'hold',
      why: `${name} is closed and Regression Testing has not verified it yet`,
    };
  if (Date.parse(request.run.startedAt) <= Date.parse(resolution.at))
    return {
      kind: 'hold',
      why: `this run started before ${name} was resolved`,
    };
  const returns =
    resolution.as === 'fixed' ||
    (resolution.as === 'not-reproducible' &&
      finding.report.confirmation.reproduced > 0);
  return returns
    ? { kind: 'reopen', match }
    : { kind: 'hold', why: `${name} was resolved as ${resolution.as}` };
}

function isNoise({ report }: PublishedFinding): boolean {
  const { reproduced, attempts } = report.confirmation;
  return reproduced < attempts || report.failure.kind === 'nondeterminism';
}

function decide(request: FilingRequest, finding: PublishedFinding): Decision {
  const match = matchFor(request.tracked, finding.fingerprint);
  if (match?.issue.state === 'open') return { kind: 'tracked' };
  if (match !== null) return decideAgain(request, match, finding);
  const runs = request.sightings[finding.fingerprint]?.runs ?? 1;
  return isNoise(finding) && runs < NOISE_RUNS
    ? {
        kind: 'hold',
        why: 'not reliably reproducible, filed only if another run sees it too',
      }
    : { kind: 'new' };
}

function byImportance(a: PublishedFinding, b: PublishedFinding): number {
  const rank = ({ report }: PublishedFinding) =>
    SEVERITIES.indexOf(report.classification.severity);
  return (
    rank(a) - rank(b) ||
    Number(isNoise(a)) - Number(isNoise(b)) ||
    a.report.minimization.steps - b.report.minimization.steps
  );
}

function withinCaps(
  request: FilingRequest,
  fresh: readonly PublishedFinding[]
): Pick<FilingPlan, 'create' | 'held'> {
  const open = request.tracked.filter(
    ({ issue, record }) => issue.state === 'open' && !record.synthetic
  ).length;
  const perTarget = new Map<string, number>();
  const create: NewFinding[] = [];
  const held: HeldFinding[] = [];
  for (const finding of fresh.toSorted(byImportance)) {
    const { target } = finding.report;
    const onTarget = perTarget.get(target) ?? 0;
    const full =
      create.length >= MAX_NEW_PER_RUN || open + create.length >= MAX_OPEN;
    if (full || onTarget >= MAX_NEW_PER_TARGET) {
      held.push({
        fingerprint: finding.fingerprint,
        target,
        why: full
          ? 'the issue cap is reached, kept for a later run'
          : `${String(MAX_NEW_PER_TARGET)} findings on this target are already new in this run`,
      });
      continue;
    }
    perTarget.set(target, onTarget + 1);
    create.push({ finding, record: newRecord(finding) });
  }
  return { create, held };
}

export function planFiling(request: FilingRequest): FilingPlan {
  const fresh: PublishedFinding[] = [];
  const held: HeldFinding[] = [];
  const reopened: IssueChange[] = [];
  for (const finding of preferred(request.findings)) {
    const decision = decide(request, finding);
    if (decision.kind === 'new') fresh.push(finding);
    if (decision.kind === 'reopen')
      reopened.push(reopening(request, decision.match, finding));
    if (decision.kind === 'hold')
      held.push({
        fingerprint: finding.fingerprint,
        target: finding.report.target,
        why: decision.why,
      });
  }
  const capped = withinCaps(request, fresh);
  return {
    create: capped.create,
    change: [...reopened, ...updates(request)],
    held: [...held, ...capped.held],
  };
}
