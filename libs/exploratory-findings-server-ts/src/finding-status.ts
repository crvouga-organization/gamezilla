import type { FindingRecord } from './finding-record';
import { RECORD_MARK, recordBlock } from './finding-record';
import { code, facts, plain } from './issue-markdown';

const STATUS_START = '<!-- exploratory-finding-status -->';
const STATUS_END = '<!-- /exploratory-finding-status -->';
const NUMBER_SLOT = 'ISSUE_NUMBER';

function reproductionText(record: FindingRecord): string {
  const latest = record.attempts.findLast(
    ({ fidelity }) => fidelity === record.discovery.fidelity
  );
  if (latest === undefined)
    return `${code(record.reproduction)}: not tried yet`;
  return `${code(record.reproduction)}: ${String(latest.reproduced)} of ${String(latest.attempts)} replays failed ${code(latest.fidelity)} on ${code(latest.sha.slice(0, 12))}`;
}

function comparisonRows({
  comparison,
}: FindingRecord): readonly (readonly [string, string])[] {
  return comparison === null
    ? []
    : [
        [
          `Compared at ${comparison.fidelity}`,
          `${code(comparison.verdict)} on ${code(comparison.sha.slice(0, 12))}: ${plain(comparison.reason, 400)}`,
        ],
      ];
}

function resolutionRows(
  record: FindingRecord
): readonly (readonly [string, string])[] {
  const { resolution, returned } = record;
  return [
    ...(resolution === null
      ? []
      : [
          [
            'Resolution',
            `${code(resolution.as)} on ${code(resolution.sha.slice(0, 12))}: ${plain(resolution.evidence.join(' '))}`,
          ] as const,
        ]),
    ...(returned === 0
      ? []
      : [['Came back', `${String(returned)} times after a fix`] as const]),
  ];
}

export function statusBlock(record: FindingRecord): string {
  const current = record.history.at(-1);
  return [
    STATUS_START,
    facts([
      ['Classification', code(current?.finding ?? 'unconfirmed')],
      [
        'Evidence',
        plain(current?.reasons.join(' ') ?? 'No evidence recorded yet.', 900),
      ],
      ['Reproduction', reproductionText(record)],
      ...comparisonRows(record),
      [
        'Seen',
        `first ${record.discovery.at}, last ${record.lastSeen} on ${code(record.lastSha.slice(0, 12))}, ${String(record.occurrences)} failing scenarios in ${String(record.runs)} runs`,
      ],
      ...resolutionRows(record),
      [
        'Fingerprint',
        record.fingerprints
          .slice(0, 5)
          .map((id) => code(id))
          .join(', '),
      ],
    ]),
    STATUS_END,
  ].join('\n');
}

export function withRecord(body: string, record: FindingRecord): string {
  const text = body.replaceAll('\r\n', '\n');
  const statusFrom = text.indexOf(STATUS_START);
  const statusTo = text.indexOf(STATUS_END);
  const recordFrom = text.lastIndexOf(RECORD_MARK);
  if (statusFrom === -1 || statusTo < statusFrom || recordFrom < statusTo)
    return [
      text.trimEnd(),
      '',
      statusBlock(record),
      '',
      recordBlock(record),
    ].join('\n');
  return [
    text.slice(0, statusFrom),
    statusBlock(record),
    text.slice(statusTo + STATUS_END.length, recordFrom),
    recordBlock(record),
  ].join('');
}

export function issueSlot(number: number | null): string {
  return number === null ? NUMBER_SLOT : String(number);
}

export function withIssueNumber(body: string, number: number): string {
  return body.replaceAll(NUMBER_SLOT, String(number));
}
