import { expect, test } from 'bun:test';
import type { TrackedFinding } from '@platform/exploratory-findings-server/tracked-finding';
import type { Fidelity } from '@platform/deterministic-scenario-shared/taxonomy';
import type { RegressionCase } from '@platform/regression-testing-harness/regression-case';
import { promotedCase } from '../src/promoted-case';
import type { CorpusVerdict } from '../src/regression-corpus';
import {
  corpusSummary,
  evidenceSummary,
  exitCodeFor,
} from '../src/regression-summary';
import type { ReplayBatch } from '../src/replay-batches';
import { replayBatches } from '../src/replay-batches';
import { FOUND_AT, played, RECORDING, tracked } from './replays';

const FOREIGN = 'f'.repeat(16);

function found(number: number, fidelity: Fidelity): TrackedFinding {
  const fingerprint = String(number).padStart(16, '0');
  const known = tracked({}, number);
  return tracked(
    {
      fingerprints: [fingerprint],
      discovery: { ...known.record.discovery, fidelity },
    },
    number
  );
}

function kept(
  id: string,
  issue: number | null,
  fidelity: Fidelity
): RegressionCase {
  const { scenario } = RECORDING;
  return promotedCase(
    {
      replay: {
        ...RECORDING,
        fingerprint: FOREIGN,
        scenario: { ...scenario, fidelity },
      },
      invariant: 'purse.keeps-coins',
      issue,
      foundAt: FOUND_AT,
    },
    { id, summary: 'The purse lost a coin.' },
    played()
  );
}

function names(batches: readonly ReplayBatch[]): readonly string[] {
  return batches.map(({ findings, cases }) =>
    [
      ...findings.map(({ issue }) => `#${String(issue.number)}`),
      ...cases.map(({ id }) => id),
    ].join(' ')
  );
}

const WORK = {
  findings: [
    found(1, 'in-process'),
    found(2, 'localhost'),
    found(3, 'localhost'),
    found(4, 'in-process'),
  ],
  corpus: [
    kept('simulated', 1, 'in-process'),
    kept('kept-for-two', 2, 'localhost'),
    kept('kept-alone', null, 'localhost'),
  ],
  turn: 0,
};

test('everything recorded in the simulation is replayed at once, and nothing else', () => {
  expect(names(replayBatches('in-process', WORK))).toEqual(['#1 #4 simulated']);
});

test('on a real stack every finding is replayed together with the case that keeps it fixed', () => {
  expect(names(replayBatches('localhost', WORK))).toEqual([
    '#2 kept-for-two',
    '#3',
    'kept-alone',
  ]);
});

test('each run on a real stack begins with another one, so all get their turn', () => {
  expect(names(replayBatches('localhost', { ...WORK, turn: 4 }))).toEqual([
    '#3',
    'kept-alone',
    '#2 kept-for-two',
  ]);
});

test('nothing to replay on a real stack is an empty plan', () => {
  expect(
    replayBatches('localhost', { findings: [], corpus: [], turn: 7 })
  ).toEqual([]);
});

function verdict(status: CorpusVerdict['status']): CorpusVerdict {
  return {
    id: status,
    status,
    detail: 'first\nsecond',
    issue: null,
    fingerprint: '',
  };
}

test('a returned defect fails the run, an unanswered case only says that it is open', () => {
  expect(exitCodeFor([])).toBe(0);
  expect(exitCodeFor([verdict('holds')])).toBe(0);
  expect(exitCodeFor([verdict('holds'), verdict('unsupported')])).toBe(2);
  expect(exitCodeFor([verdict('inconclusive'), verdict('drifted')])).toBe(1);
  const summary = corpusSummary(
    [verdict('holds'), verdict('unsupported'), verdict('returned')],
    'localhost'
  );
  expect(summary).toContain('1 of 3 known defects stay fixed');
  expect(summary).toContain('**unsupported** unsupported: first second');
  expect(summary).toContain('**returned** returned: first second');
});

test('the summary names the findings that got no answer', () => {
  expect(evidenceSummary([], [12])).toContain('#12 got no answer');
  expect(evidenceSummary([], [])).toContain('None waits.');
});
