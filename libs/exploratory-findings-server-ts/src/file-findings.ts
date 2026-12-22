import type { Moment } from './duplicate-plan';
import { planDuplicates } from './duplicate-plan';
import type { HeldFinding } from './filing-plan';
import { planFiling } from './filing-plan';
import type { FindingsFile } from './findings-file';
import type { AppliedChanges, IssueTracker } from './issue-tracker';
import { applyChanges, fileNewFindings } from './issue-tracker';
import { trackedFindings } from './tracked-finding';

export type FilingRequest = {
  readonly file: FindingsFile;
  readonly labels: readonly string[];
  readonly selfTest: boolean;
  readonly moment: Moment;
};

export type FilingReport = AppliedChanges & {
  readonly created: readonly number[];
  readonly unlisted: readonly number[];
  readonly held: readonly HeldFinding[];
  readonly ignored: readonly string[];
};

export async function fileFindings(
  tracker: IssueTracker,
  { file, labels, selfTest, moment }: FilingRequest
): Promise<FilingReport> {
  const listed = await tracker.list();
  const before = trackedFindings(listed);
  const repair = await applyChanges(
    tracker,
    listed,
    planDuplicates(
      before.findings.filter(({ record }) => record.synthetic === selfTest),
      moment
    )
  );
  const issues = repair.changed.length === 0 ? listed : await tracker.list();
  const { findings, unreadable } = trackedFindings(issues);
  const wanted = file.findings.filter(
    ({ report }) => report.provenance.synthetic === selfTest
  );
  const plan = planFiling({
    run: file.run,
    findings: wanted,
    sightings: file.sightings,
    comparisons: file.comparisons,
    tracked: findings.filter(({ record }) => record.synthetic === selfTest),
  });
  const applied = await applyChanges(tracker, issues, plan.change);
  const created = await fileNewFindings(tracker, plan.create, {
    runUrl: file.run.url,
    labels,
  });
  const unlisted =
    created.length === 0 || (await tracker.untilListed(created)) ? [] : created;
  const otherKind = file.findings.length - wanted.length;
  return {
    created,
    changed: [...repair.changed, ...applied.changed],
    skipped: [...repair.skipped, ...applied.skipped],
    held: plan.held,
    unlisted,
    ignored: [
      ...unreadable,
      ...file.rejected,
      ...(otherKind === 0
        ? []
        : [
            `${String(otherKind)} ${selfTest ? 'real' : 'synthetic'} findings do not belong in this queue`,
          ]),
    ],
  };
}

export function filingSummary(report: FilingReport): string {
  const issues = (numbers: readonly number[]): string =>
    numbers.length === 0
      ? 'none'
      : [...new Set(numbers)].map((number) => `#${String(number)}`).join(', ');
  return [
    '### Exploratory findings',
    '',
    `- New issues: ${issues(report.created)}`,
    `- Updated issues: ${issues(report.changed)}`,
    `- Changed by someone else meanwhile, left for the next run: ${issues(report.skipped)}`,
    ...(report.unlisted.length === 0
      ? []
      : [
          `- GitHub does not list ${issues(report.unlisted)} yet: a run that starts now could file it twice, and the one after would merge the two`,
        ]),
    ...report.held.map(
      ({ fingerprint, target, why }) =>
        `- Not filed: \`${fingerprint}\` on \`${target}\`, ${why}`
    ),
    ...report.ignored.map((line) => `- Ignored: ${line.replaceAll('\n', ' ')}`),
    '',
  ].join('\n');
}
