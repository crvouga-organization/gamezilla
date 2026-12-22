import { describe, expect, test } from 'bun:test';
import { measureFindings, productBugYield } from '../src/effectiveness';
import { applyChanges } from '../src/issue-tracker';
import type { Reclassification } from '../src/reclassify';
import { reclassify } from '../src/reclassify';
import type { ReplayEvidence } from '../src/resolution-plan';
import { needsReplay } from '../src/resolution-plan';
import {
  EVIDENCE_SCHEMA,
  EVIDENCE_VERSION,
  readEvidenceFile,
  resolveFindings,
} from '../src/resolve-findings';
import { alreadyTracked } from '../src/tracked-finding';
import { file, findingsIn, RUN_URL } from './filing';
import type { MemoryTracker } from './memory-tracker';
import { memoryTracker } from './memory-tracker';
import { DISCOVERED_AT, FIXED_SHA, purseFinding } from './purse-fixture';

const CLASSIFIED_AT = '2026-12-01T12:00:00.000Z';
const MERGED_AT = '2026-12-01T14:00:00.000Z';
const VERIFIED_AT = '2026-12-01T15:00:00.000Z';

const BUG: Reclassification = {
  finding: 'product-bug',
  reason: 'Taking 100 coins out and back in loses one in production code.',
  basis: 'specs/purse/purse.feature',
  intended: false,
};

async function trackedOne(issues: MemoryTracker) {
  const [finding] = await findingsIn(issues);
  if (finding === undefined) throw new Error('no finding is tracked');
  return finding;
}

async function classifyAs(issues: MemoryTracker, change: Reclassification) {
  const finding = await trackedOne(issues);
  const applied = reclassify(finding, change, {
    sha: FIXED_SHA,
    time: CLASSIFIED_AT,
    by: 'an agent',
  });
  await applyChanges(issues, [finding.issue], [applied]);
}

function evidence(
  replay: ReplayEvidence['replay'],
  cases: ReplayEvidence['cases'] = []
): ReplayEvidence {
  return {
    number: 1,
    replay,
    attempts: 3,
    reproduced: replay === 'fails' ? 3 : 0,
    fidelity: 'in-process',
    detail: 'what the replay said',
    cases,
  };
}

async function verify(
  issues: MemoryTracker,
  found: readonly ReplayEvidence[],
  at = VERIFIED_AT
) {
  const { changes } = await resolveFindings(
    issues,
    readEvidenceFile({
      schema: EVIDENCE_SCHEMA,
      version: EVIDENCE_VERSION,
      sha: FIXED_SHA,
      at,
      url: RUN_URL,
      evidence: found,
    })
  );
  return changes;
}

async function closedAs(change: Reclassification | null) {
  const issues = memoryTracker(() => MERGED_AT);
  const finding = await purseFinding();
  await file(issues, [finding]);
  if (change !== null) await classifyAs(issues, change);
  issues.edit(1, { state: 'closed', closedAt: MERGED_AT });
  const held = [
    {
      id: 'purse-loses-coins',
      status: 'holds',
      fingerprint: finding.fingerprint,
    },
  ] as const;
  return { issues, finding, held: [...held] };
}

describe('an issue counts as fixed only with evidence', () => {
  test('the counterexample passes on main and a regression case holds', async () => {
    const { issues, held } = await closedAs(BUG);
    await verify(issues, [evidence('passes', held)]);
    const { issue, record } = await trackedOne(issues);
    expect(issue.state).toBe('closed');
    expect(issue.labels).toContain('resolution:fixed');
    expect(issue.labels).toContain('finding:product-bug');
    expect(issue.labels).toContain('source:exploratory-testing');
    expect(record.resolution).toMatchObject({ as: 'fixed', sha: FIXED_SHA });
    expect(record.history.map(({ finding }) => finding)).toEqual([
      'unconfirmed',
      'product-bug',
    ]);
  });

  test.each([
    ['the counterexample still fails', 'fails', true],
    ['it fails in another way', 'fails-differently', true],
    ['the replay cannot run any more', 'incompatible', false],
    ['the replay skips steps', 'skips-steps', false],
    ['no regression case was added', 'passes', false],
  ] as const)('%s → reopened', async (_why, replay, withCase) => {
    const { issues, held } = await closedAs(BUG);
    await verify(issues, [evidence(replay, withCase ? held : [])]);
    const { issue } = await trackedOne(issues);
    expect(issue.state).toBe('open');
    expect(issue.labels.some((label) => label.startsWith('resolution:'))).toBe(
      false
    );
    expect(issues.comments).toHaveLength(1);
  });

  test.each([
    ['a case for another defect', 'holds', 'f'.repeat(16)],
    ['a case that fails', 'returned', null],
    ['a case that drifted', 'drifted', null],
  ] as const)('%s is no evidence', async (_what, status, fingerprint) => {
    const { issues, finding } = await closedAs(BUG);
    await verify(issues, [
      evidence('passes', [
        {
          id: 'other',
          status,
          fingerprint: fingerprint ?? finding.fingerprint,
        },
      ]),
    ]);
    expect(issues.get(1).state).toBe('open');
  });
});

describe('an issue closed too early', () => {
  test('waits for a measurement', async () => {
    const { issues } = await closedAs(BUG);
    expect(await verify(issues, [])).toEqual([]);
  });

  test('closing without a classification reopens it', async () => {
    const { issues, held } = await closedAs(null);
    await verify(issues, [evidence('passes', held)]);
    expect(issues.get(1).state).toBe('open');
    expect(issues.comments[0]).toContain('exploratory classify --issue 1');
  });

  test('it is reopened a bounded number of times', async () => {
    const { issues } = await closedAs(BUG);
    for (let round = 0; round < 9; round++) {
      await verify(issues, [evidence('fails')]);
      issues.edit(1, { state: 'closed', closedAt: MERGED_AT });
    }
    expect(issues.comments.length).toBeLessThanOrEqual(5);
  });
});

test.each([
  ['false-positive', false, 'resolution:false-positive'],
  ['false-positive', true, 'resolution:expected-behavior'],
  ['simulator-bug', false, 'resolution:fixed'],
] as const)('%s (intended: %p) ends as %s', async (kind, intended, label) => {
  const { issues, held } = await closedAs({
    ...BUG,
    finding: kind,
    intended,
  });
  await verify(issues, [evidence('passes', held)]);
  expect(issues.get(1).labels).toContain(label);
});

test('a fixed defect that comes back reopens its own issue', async () => {
  const { issues, held } = await closedAs(BUG);
  await verify(issues, [evidence('passes', held)]);
  const [resolved] = await findingsIn(issues);
  expect(resolved === undefined ? null : needsReplay(resolved)).toBe(true);

  const stale = await file(issues, [await purseFinding()], {
    startedAt: '2026-12-01T14:30:00.000Z',
  });
  expect(stale.held.map(({ why }) => why).join()).toContain('started before');
  expect(issues.get(1).state).toBe('closed');

  const later = await purseFinding({
    sha: FIXED_SHA,
    at: '2026-12-05T10:00:00.000Z',
  });
  await file(issues, [later], { startedAt: '2026-12-05T10:00:00.000Z' });
  const { issue, record } = await trackedOne(issues);
  expect(issues.all()).toHaveLength(1);
  expect(issue.state).toBe('open');
  expect(issue.labels).toContain('regression:returned');
  expect(issue.labels).not.toContain('resolution:fixed');
  expect(record).toMatchObject({ returned: 1, resolution: null });
});

test('a recording that no longer runs is replaced by its regression case', async () => {
  const { issues, held } = await closedAs(BUG);
  await verify(issues, [evidence('incompatible', held)]);
  const { issue, record } = await trackedOne(issues);
  expect(issue.labels).toContain('resolution:fixed');
  expect(record.resolution?.evidence.join(' ')).toContain('no longer runs');
});

test('regression testing alone also notices a returned defect', async () => {
  const { issues, held } = await closedAs(BUG);
  await verify(issues, [evidence('passes', held)]);
  await verify(issues, [evidence('fails')], '2026-12-06T00:00:00.000Z');
  expect(issues.get(1)).toMatchObject({ state: 'open' });
  expect(issues.get(1).labels).toContain('regression:returned');
});

test('an open finding shows whether main still reproduces it', async () => {
  const issues = memoryTracker(() => MERGED_AT);
  await file(issues, [await purseFinding()]);
  await verify(issues, [evidence('passes')]);
  expect(issues.get(1).state).toBe('open');
  expect(issues.get(1).labels).toContain('reproduction:failed');
  expect(await verify(issues, [evidence('passes')])).toEqual([]);
});

describe('a classification needs evidence', () => {
  test.each([
    ['a bare claim', { ...BUG, reason: 'it is a bug' }],
    ['a product bug without a contract', { ...BUG, basis: null }],
    [
      'a dismissal without a contract',
      { ...BUG, finding: 'false-positive', basis: null },
    ],
    [
      'calling a reproduced finding unreproducible',
      { ...BUG, finding: 'unreproducible' },
    ],
  ] as const)('%s is refused', async (_what, change) => {
    const issues = memoryTracker(() => MERGED_AT);
    await file(issues, [await purseFinding()]);
    expect(classifyAs(issues, change)).rejects.toThrow();
  });

  test('downgrading a product bug needs the contract too', async () => {
    const { issues } = await closedAs(BUG);
    const downgrade = {
      ...BUG,
      finding: 'generator-bug',
      basis: null,
    } as const;
    expect(classifyAs(issues, downgrade)).rejects.toThrow('--basis');
  });
});

test('metrics separate product bugs, noise and pending findings', async () => {
  const { issues, held } = await closedAs(BUG);
  await verify(issues, [evidence('passes', held)]);
  await file(issues, [
    await purseFinding({ message: 'the purse has a hole' }),
    await purseFinding({
      message: 'the purse is a self-test',
      synthetic: true,
    }),
  ]);
  const tracked = await findingsIn(issues);
  const metrics = measureFindings(tracked);
  expect(metrics.unique).toBe(2);
  expect(metrics.productBugs).toMatchObject({
    confirmed: 1,
    verifiedFixed: 1,
    open: 0,
    closedUnverified: 0,
    byMechanism: { 'property-based': 1, differential: 1 },
  });
  expect(metrics.remediation).toMatchObject({
    hoursToIssue: { count: 2, median: 4 },
    hoursToClassification: { count: 1, median: 2 },
    hoursToMergedFix: { count: 1, median: 4 },
    hoursFromFixToVerified: { count: 1, median: 1 },
  });
  expect(metrics.signal).toMatchObject({
    adjudicated: 1,
    pending: 1,
    productBugPrecision: 1,
    falsePositiveRate: 0,
    reproductionRate: 1,
    replaySuccessRate: 1,
    duplicateRate: 0,
    verifiedFixRate: 1,
  });
  expect(metrics.shrinking).toMatchObject({ findings: 2, outOfTime: 0 });
  const explored = { scenarios: 4_000_000, runnerHours: 8 };
  expect(
    productBugYield(tracked, { ...explored, since: DISCOVERED_AT })
  ).toEqual({ found: 1, perMillionScenarios: 0.25, perRunnerHour: 0.125 });
  expect(
    productBugYield(tracked, { ...explored, since: MERGED_AT }).found
  ).toBe(0);
});

test('exploration keeps looking for a defect that was fixed, and not for one that is known or intended', async () => {
  const { issues, finding, held } = await closedAs(BUG);
  const known = async () => alreadyTracked(await findingsIn(issues));
  expect(await known()).toEqual([]);
  await verify(issues, [evidence('passes', held)]);
  expect(await known()).toEqual([]);
  issues.edit(1, { state: 'open', closedAt: null });
  expect(await known()).toEqual([finding.fingerprint]);
  const intended = await closedAs({
    finding: 'false-positive',
    reason: 'The rules say that the purse keeps one coin as a fee.',
    basis: 'specs/purse/purse.feature',
    intended: true,
  });
  await verify(intended.issues, [evidence('passes')]);
  expect(alreadyTracked(await findingsIn(intended.issues))).toEqual([
    finding.fingerprint,
  ]);
});
