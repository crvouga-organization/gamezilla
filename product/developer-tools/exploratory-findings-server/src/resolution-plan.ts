import * as z from 'zod';
import type { Moment } from './duplicate-plan';
import { LABELS, labelFor, labelsIn } from './finding-labels';
import type { FindingRecord } from './finding-record';
import type { Resolution } from './finding-states';
import { withRecord } from './finding-status';
import { runText } from './issue-markdown';
import type { IssueChange, TrackedFinding } from './tracked-finding';
import { classificationOf, resolutionOf } from './tracked-finding';

const REPLAY_RESULTS = [
  'passes',
  'fails',
  'fails-differently',
  'skips-steps',
  'incompatible',
] as const;

const CASE = z.object({
  id: z.string().max(200),
  status: z.enum([
    'holds',
    'returned',
    'broken-differently',
    'drifted',
    'incompatible',
  ]),
  fingerprint: z.string().max(64),
});

export const REPLAY_EVIDENCE = z.object({
  number: z.int().positive(),
  replay: z.enum(REPLAY_RESULTS),
  attempts: z.int().min(1).max(20),
  reproduced: z.int().min(0),
  fidelity: z.enum(['in-process', 'localhost']),
  detail: z.string().max(1_000),
  cases: z.array(CASE).max(50),
});

export type ReplayEvidence = z.infer<typeof REPLAY_EVIDENCE>;

export type ResolutionRequest = {
  readonly tracked: readonly TrackedFinding[];
  readonly evidence: readonly ReplayEvidence[];
  readonly moment: Moment;
  readonly runUrl: string | null;
};

const REOPEN_LIMIT = 5;

type Verdict =
  | { readonly kind: 'wait' }
  | {
      readonly kind: 'resolve';
      readonly as: Resolution;
      readonly evidence: readonly string[];
    }
  | { readonly kind: 'reopen'; readonly why: string };

function heldCases(
  { record }: TrackedFinding,
  { cases }: ReplayEvidence
): readonly string[] {
  return cases.flatMap(({ id, status, fingerprint }) =>
    status === 'holds' && record.fingerprints.includes(fingerprint) ? [id] : []
  );
}

function passing(
  finding: TrackedFinding,
  evidence: ReplayEvidence,
  sha: string
): Verdict {
  const kind = classificationOf(finding);
  const passes = `The original counterexample passes on ${sha}.`;
  if (kind === 'false-positive')
    return {
      kind: 'resolve',
      as: finding.record.intended ? 'expected-behavior' : 'false-positive',
      evidence: ['The corrected check accepts the recorded scenario.', passes],
    };
  if (kind === 'unreproducible')
    return { kind: 'resolve', as: 'not-reproducible', evidence: [passes] };
  const held = heldCases(finding, evidence);
  return held.length === 0
    ? {
        kind: 'reopen',
        why: `the counterexample passes on \`${sha}\`, but no regression case keeps it that way. Regression promotion: \`bun run --silent regression promote --issue ${String(finding.issue.number)} --id <short-name>\``,
      }
    : {
        kind: 'resolve',
        as: 'fixed',
        evidence: [passes, `Regression cases hold: ${held.join(', ')}.`],
      };
}

function notReplayed(
  finding: TrackedFinding,
  evidence: ReplayEvidence
): Verdict {
  const held = heldCases(finding, evidence);
  return held.length === 0
    ? {
        kind: 'reopen',
        why: `the recorded counterexample no longer runs as recorded (${evidence.detail}), which is not evidence of a fix. Record it again in the current format, show that it failed without the fix, and promote it as a regression case`,
      }
    : {
        kind: 'resolve',
        as: 'fixed',
        evidence: [
          `The original recording no longer runs as recorded (${evidence.detail}).`,
          `Its regression cases, which failed before the fix, hold: ${held.join(', ')}.`,
        ],
      };
}

function judgeClosed(
  finding: TrackedFinding,
  evidence: ReplayEvidence | undefined,
  sha: string
): Verdict {
  const kind = classificationOf(finding);
  if (kind === 'duplicate')
    return {
      kind: 'resolve',
      as: 'duplicate',
      evidence: ['Classified as a duplicate.'],
    };
  if (kind === 'unconfirmed')
    return {
      kind: 'reopen',
      why: `it was closed without deciding whose defect it is. Record the evidence with \`bun run --silent exploratory classify --issue ${String(finding.issue.number)} --finding <kind> --reason "<evidence>"\``,
    };
  if (evidence === undefined) return { kind: 'wait' };
  if (evidence.replay === 'passes') return passing(finding, evidence, sha);
  if (evidence.replay === 'skips-steps' || evidence.replay === 'incompatible')
    return notReplayed(finding, evidence);
  return {
    kind: 'reopen',
    why: `the counterexample still ${evidence.replay === 'fails' ? 'fails' : 'fails, in another way,'} on \`${sha}\`: ${evidence.detail.replaceAll('`', "'").slice(0, 300)}`,
  };
}

function withAttempt(
  record: FindingRecord,
  evidence: ReplayEvidence | undefined,
  { sha, time, by }: Moment
): FindingRecord {
  if (evidence === undefined) return record;
  const { fidelity, attempts, reproduced } = evidence;
  return {
    ...record,
    attempts: [
      ...record.attempts,
      { at: time, sha, fidelity, attempts, reproduced, by },
    ],
  };
}

function resolved(
  finding: TrackedFinding,
  verdict: Extract<Verdict, { kind: 'resolve' }>,
  { moment, runUrl }: ResolutionRequest,
  record: FindingRecord
): IssueChange {
  const { issue } = finding;
  return {
    number: issue.number,
    why: `resolved as ${verdict.as}`,
    addLabels: [labelFor('resolution', verdict.as)],
    removeLabels: labelsIn(issue.labels, 'resolution'),
    body: withRecord(issue.body, {
      ...record,
      resolution: {
        as: verdict.as,
        at: moment.time,
        sha: moment.sha,
        evidence: [...verdict.evidence],
      },
    }),
    comment: `${moment.by} resolved this as \`${verdict.as}\`. ${verdict.evidence.join(' ')} Run: ${runText(runUrl)}`,
  };
}

function reopened(
  { issue }: TrackedFinding,
  why: string,
  { moment, runUrl }: ResolutionRequest,
  record: FindingRecord
): IssueChange {
  return {
    number: issue.number,
    why,
    state: 'open',
    body: withRecord(issue.body, { ...record, reopened: record.reopened + 1 }),
    comment: `${moment.by} reopened this: ${why}. Run: ${runText(runUrl)}`,
  };
}

function planClosed(
  request: ResolutionRequest,
  finding: TrackedFinding,
  evidence: ReplayEvidence | undefined
): readonly IssueChange[] {
  const verdict = judgeClosed(finding, evidence, request.moment.sha);
  if (verdict.kind === 'wait') return [];
  const record = withAttempt(finding.record, evidence, request.moment);
  if (verdict.kind === 'resolve')
    return [resolved(finding, verdict, request, record)];
  return finding.record.reopened >= REOPEN_LIMIT
    ? []
    : [reopened(finding, verdict.why, request, record)];
}

function planFixed(
  { moment, runUrl }: ResolutionRequest,
  finding: TrackedFinding,
  evidence: ReplayEvidence | undefined
): readonly IssueChange[] {
  if (evidence?.replay !== 'fails') return [];
  const { issue, record } = finding;
  return [
    {
      number: issue.number,
      why: 'the fixed defect came back',
      state: 'open',
      addLabels: [LABELS.returned, labelFor('reproduction', 'confirmed')],
      removeLabels: [
        ...labelsIn(issue.labels, 'resolution'),
        ...labelsIn(issue.labels, 'reproduction'),
      ],
      body: withRecord(issue.body, {
        ...withAttempt(record, evidence, moment),
        reproduction: 'confirmed',
        resolution: null,
        returned: record.returned + 1,
      }),
      comment: `This was fixed, and its counterexample fails again on \`${moment.sha}\`. Run: ${runText(runUrl)}`,
    },
  ];
}

function planOpen(
  { moment }: ResolutionRequest,
  { issue, record }: TrackedFinding,
  evidence: ReplayEvidence | undefined
): readonly IssueChange[] {
  if (evidence === undefined) return [];
  const now =
    evidence.replay === 'fails'
      ? 'confirmed'
      : evidence.replay === 'incompatible'
        ? 'pending'
        : 'failed';
  if (now === record.reproduction) return [];
  return [
    {
      number: issue.number,
      why: `reproduction is now ${now}`,
      addLabels: [labelFor('reproduction', now)],
      removeLabels: labelsIn(issue.labels, 'reproduction'),
      body: withRecord(issue.body, {
        ...withAttempt(record, evidence, moment),
        reproduction: now,
      }),
    },
  ];
}

export function planResolutions(
  request: ResolutionRequest
): readonly IssueChange[] {
  const evidence = new Map(
    request.evidence.map((entry) => [entry.number, entry])
  );
  return request.tracked.flatMap((finding) => {
    const known = evidence.get(finding.issue.number);
    if (finding.issue.state === 'open')
      return planOpen(request, finding, known);
    const resolution = resolutionOf(finding);
    if (resolution === null) return planClosed(request, finding, known);
    return resolution.as === 'fixed' ? planFixed(request, finding, known) : [];
  });
}

export function needsReplay(finding: TrackedFinding): boolean {
  const resolution = resolutionOf(finding);
  return (
    finding.record.replay !== null &&
    (resolution === null || resolution.as === 'fixed')
  );
}
