import type { FilingReport } from '../src/file-findings';
import { fileFindings } from '../src/file-findings';
import type { Sighting } from '../src/filing-plan';
import type { ComparedFinding } from '../src/finding-record';
import type { IssueTracker } from '../src/issue-tracker';
import type { PublishedFinding } from '../src/published-finding';
import type { TrackedFinding } from '../src/tracked-finding';
import { trackedFindings } from '../src/tracked-finding';
import { SHA } from './purse-fixture';

export const RUN_URL = 'https://github.com/example/repo/actions/runs/7';

export async function findingsIn(
  tracker: IssueTracker
): Promise<readonly TrackedFinding[]> {
  const { findings, unreadable } = trackedFindings(await tracker.list());
  if (unreadable.length > 0) throw new Error(unreadable.join('\n'));
  return findings;
}

export function file(
  tracker: IssueTracker,
  findings: readonly PublishedFinding[],
  options: {
    readonly startedAt?: string;
    readonly sightings?: Readonly<Record<string, Sighting>>;
    readonly comparisons?: readonly ComparedFinding[];
    readonly selfTest?: boolean;
  } = {}
): Promise<FilingReport> {
  return fileFindings(tracker, {
    file: {
      run: {
        sha: SHA,
        startedAt: options.startedAt ?? '2026-12-01T09:00:00.000Z',
        url: RUN_URL,
      },
      findings,
      sightings: options.sightings ?? {},
      comparisons: options.comparisons ?? [],
      rejected: [],
    },
    labels: [],
    selfTest: options.selfTest ?? false,
    moment: {
      sha: SHA,
      time: '2026-12-02T10:30:00.000Z',
      by: 'Exploratory Testing',
    },
  });
}
