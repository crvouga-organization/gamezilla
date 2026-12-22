import * as z from 'zod';
import type { AppliedChanges, IssueTracker } from './issue-tracker';
import { applyChanges } from './issue-tracker';
import { COMMIT, INSTANT } from './published-finding';
import { planResolutions, REPLAY_EVIDENCE } from './resolution-plan';
import type { IssueChange } from './tracked-finding';
import { trackedFindings } from './tracked-finding';

export const EVIDENCE_SCHEMA = 'regression-evidence';
export const EVIDENCE_VERSION = 1;

const EVIDENCE_FILE = z.object({
  schema: z.literal(EVIDENCE_SCHEMA),
  version: z.literal(EVIDENCE_VERSION),
  sha: COMMIT,
  at: INSTANT,
  url: z.url().max(500).nullable(),
  evidence: z.array(REPLAY_EVIDENCE).max(2_000),
});

export type EvidenceFile = z.infer<typeof EVIDENCE_FILE>;

export type ResolutionReport = AppliedChanges & {
  readonly changes: readonly IssueChange[];
};

export function readEvidenceFile(value: unknown): EvidenceFile {
  return EVIDENCE_FILE.parse(value);
}

export function evidenceFile(
  content: Omit<EvidenceFile, 'schema' | 'version'>
): EvidenceFile {
  return readEvidenceFile({
    schema: EVIDENCE_SCHEMA,
    version: EVIDENCE_VERSION,
    ...content,
  });
}

export async function resolveFindings(
  tracker: IssueTracker,
  file: EvidenceFile
): Promise<ResolutionReport> {
  const issues = await tracker.list();
  const changes = planResolutions({
    tracked: trackedFindings(issues).findings,
    evidence: file.evidence,
    moment: { sha: file.sha, time: file.at, by: 'Regression Testing' },
    runUrl: file.url,
  });
  return { changes, ...(await applyChanges(tracker, issues, changes)) };
}

export function resolutionSummary(report: ResolutionReport): string {
  return [
    '### Exploratory findings checked on main',
    '',
    ...(report.changes.length === 0 ? ['- Nothing changed.'] : []),
    ...report.changes.map(
      ({ number, why }) =>
        `- #${String(number)}: ${why.replaceAll('\n', ' ')}${report.skipped.includes(number) ? ' (left for the next run)' : ''}`
    ),
    '',
  ].join('\n');
}
