import { expect, test } from 'bun:test';
import { verifyMergeEvidence } from './factory-merge-evidence';
import { candidate, evidence, success } from './factory-ui-fixture';

const base = 'd'.repeat(40);
const digest = 'e'.repeat(64);
const now = 1_800_000_000;
const checks = Object.fromEntries(
  'correctness requirements security maintainability architecture tests regression performance accessibility integrity complexity scope sideEffects'
    .split(' ')
    .map((area) => [
      area,
      'Checked ' + area + ' against the acceptance scenarios',
    ])
);
const finding = {
  id: 'schema-change',
  severity: 'critical',
  status: 'resolved',
  action: 'Add a restore test',
  resolution: 'Confirmed recovery in a private cluster',
};
const impacts = { data: 'Validated the migration and restore' };

function member(number: number, head: string) {
  return {
    head,
    number,
    author: 24,
    pusher: 26,
    contributors: [24, 25],
    impacts: ['data'],
    reviewIds: { general: number * 10, policy: number * 10 + 1 },
  };
}

function reviews(pr: ReturnType<typeof member>) {
  const { head, number } = pr;
  function approval(user: number, role: 'general' | 'policy') {
    return {
      id: pr.reviewIds[role],
      user: { id: user },
      state: 'APPROVED',
      commit_id: head,
      submitted_at: '2026-01-01T00:00:00Z',
      body: JSON.stringify({
        role,
        head,
        base,
        schema: 1,
        checks,
        impacts,
        findings: [finding],
      }),
    };
  }
  return {
    number,
    head,
    base,
    state: 'open',
    draft: false,
    unresolvedThreads: 0,
    total_count: 2,
    reviews: [approval(12, 'general'), approval(13, 'policy')],
  };
}

function report(range: string) {
  const counts = {
    linesHit: 40,
    linesFound: 50,
    functionsHit: 3,
    functionsFound: 4,
    filesReached: 1,
    filesTotal: 1,
    branchesHit: 7,
    branchesFound: 10,
  };
  return {
    snapshot: { head: candidate.revision, range, digest },
    meta: { ranPackages: 1, failed: [], skipped: [] },
    violations: [],
    packages: [{ name: 'rules', tier: 'product', ...counts }],
    totals: { name: 'all', tier: 'all', ...counts },
    tiers: [{ name: 'product', tier: 'product', ...counts }],
    execution: {
      rules: {
        statements: [20, 40],
        changed: [19, 20],
        branches: [7, 10],
        misses: ['rule.ts#43'],
      },
    },
    mutants: { total: 5, killed: 5, campaigns: { rules: 5 } },
    mutationTests: { passed: 2, total: 2 },
  };
}

function sample(queue = true) {
  const { repositoryId, revision } = candidate;
  const event = queue ? 'merge_group' : 'pull_request';
  const head = queue ? revision : candidate.head;
  const identity = { event, repositoryId, base, head, revision };
  const members = [member(7, candidate.head)];
  if (queue) members.push(member(10, 'f'.repeat(40)));
  const range = base + (queue ? '...' : '..') + revision;
  const gates =
    'scope integrity security compatibility migration deployment verification coverage'
      .split(' ')
      .map((name, i) => ({
        ...identity,
        ...success,
        name,
        runId: 100 + i,
        attempt: 2,
        issuer: 42,
        completedAt: now - 2,
      }));
  const target = {
    ...identity,
    branch: 'main',
    observedAt: now,
    paused: false,
    reviewerId: 12,
    policyReviewerId: 13,
    attestorAppId: 42,
    members,
    ui: candidate,
    gates: Object.fromEntries(gates.map((gate) => [gate.name, { ...gate }])),
    coverage: {
      digest,
      head: revision,
      range,
      inventory: {
        rules: { changed: 20, files: 1, statements: 40, branches: 10 },
      },
    },
  };
  const proof = {
    ...identity,
    members: members.map(reviews),
    gates,
    ui: evidence({ ...candidate, event, head }),
    coverage: report(range),
  };
  return { target, proof, baseline: report('HEAD') };
}

function verify({ target, proof, baseline }: ReturnType<typeof sample>) {
  return verifyMergeEvidence(target, proof, baseline, now);
}

test('full independent verification binds the ordered queue or exact PR integration result', () => {
  for (const queue of [true, false]) {
    const data = sample(queue);
    expect(verify(data)).toMatchObject({
      revision: candidate.revision,
      coverage: { packages: 1, mutants: 5 },
      shards: 2,
      issuer: 42,
    });
    expect(verify(data).members).toHaveLength(queue ? 2 : 1);
  }
});

test('reject stale or partial membership, changed risks and conflicts of interest', () => {
  for (const patch of [
    { paused: true },
    { branch: 'feature' },
    { observedAt: now - 1800 },
    { observedAt: now + 1 },
    { attestorAppId: 15368 },
    { policyReviewerId: 12 },
    { repositoryId: 11 },
    { base: 'b'.repeat(40) },
    { members: [] },
    { members: [member(7, candidate.head), member(7, candidate.head)] },
  ]) {
    const d = sample();
    expect(() => verify({ ...d, target: { ...d.target, ...patch } })).toThrow();
  }
  for (const patch of [
    { pusher: 12 },
    { author: 13 },
    { contributors: [12] },
    { contributors: [] },
    { impacts: ['security'] },
    { reviewIds: { general: 1, policy: 2 } },
  ]) {
    const d = sample();
    Object.assign(d.target.members.at(-1) ?? {}, patch);
    expect(() => verify(d)).toThrow();
  }
  for (const patch of [
    { draft: true },
    { state: 'closed' },
    { head: candidate.head },
    { unresolvedThreads: 1 },
    { total_count: 3 },
  ]) {
    const d = sample();
    Object.assign(d.proof.members.at(-1) ?? {}, patch);
    expect(() => verify(d)).toThrow();
  }
  const d = sample();
  d.proof.members.reverse();
  expect(() => verify(d)).toThrow();
  d.proof.members.pop();
  expect(() => verify(d)).toThrow();
});

test('a superseded, dismissed or unresolved approval cannot authorize the integration', () => {
  for (const patch of [
    { state: 'DISMISSED' },
    { state: 'CHANGES_REQUESTED' },
    { commit_id: base },
    { submitted_at: '2024-01-01T00:00:00Z' },
    { submitted_at: '2100-01-01T00:00:00Z' },
    { user: { id: 12 } },
  ]) {
    const data = sample();
    Object.assign(data.proof.members.at(-1)?.reviews.at(-1) ?? {}, patch);
    expect(() => verify(data)).toThrow();
  }
  for (const patch of [
    { head: base },
    { base: candidate.head },
    { role: 'general' },
    { checks: {} },
    { impacts: {} },
    { findings: [finding, finding] },
    { findings: [{ ...finding, status: 'open' }] },
  ]) {
    const data = sample(false);
    const review = data.proof.members.at(-1)?.reviews.at(-1);
    if (!review) throw new Error('Missing review');
    review.body = JSON.stringify({
      role: 'policy',
      head: candidate.head,
      base,
      schema: 1,
      checks,
      impacts,
      findings: [],
      ...patch,
    });
    expect(() => verify(data)).toThrow();
  }
});

test('missed reruns, wrong issuers, stale verdicts and partial UI jobs block progression', () => {
  for (const patch of [
    { attempt: 1 },
    { issuer: 15368 },
    { completedAt: now + 1 },
    { completedAt: now - 1800 },
    { revision: base },
    { status: 'pending' },
    { conclusion: 'skipped' },
    { runId: 1 },
    { name: 'scope' },
  ]) {
    const data = sample();
    Object.assign(data.proof.gates.at(-1) ?? {}, patch);
    expect(() => verify(data)).toThrow();
  }
  for (const patch of [
    { attempt: 3 },
    { status: 'pending' },
    { conclusion: 'cancelled' },
    { revision: base },
    { completedAt: now },
  ]) {
    const data = sample();
    Object.assign(data.target.gates['coverage'] ?? {}, patch);
    expect(() => verify(data)).toThrow();
  }
  for (const completedAt of [now - 1800, now + 1]) {
    const data = sample();
    Object.assign(data.proof.gates.at(-1) ?? {}, { completedAt });
    Object.assign(data.target.gates['coverage'] ?? {}, { completedAt });
    expect(() => verify(data)).toThrow();
  }
  const d = sample();
  d.proof.ui.page.jobs.pop();
  expect(() => verify(d)).toThrow();
  const e = sample();
  e.proof.gates.pop();
  expect(() => verify(e)).toThrow();
});

test('reject transferred or weakened coverage despite a reported successful gate', () => {
  for (const patch of [
    { snapshot: { digest, head: candidate.revision, range: 'HEAD' } },
    { packages: [] },
    { violations: ['regression'] },
    { meta: { ranPackages: 1, failed: ['rules'] } },
    { mutationTests: { passed: 1, total: 2 } },
    { mutants: { total: 4, killed: 4, campaigns: { rules: 4 } } },
    { mutants: { total: 5, killed: 4, campaigns: { rules: 5 } } },
  ]) {
    const d = sample();
    Object.assign(d.proof.coverage, patch);
    expect(() => verify(d)).toThrow();
  }
  for (const patch of [
    { linesHit: 39 },
    { functionsHit: 5 },
    { filesReached: 0 },
    { branchesHit: 9 },
  ]) {
    const d = sample();
    const { packages, totals, tiers } = d.proof.coverage;
    for (const row of [...packages, totals, ...tiers])
      Object.assign(row, patch);
    expect(() => verify(d)).toThrow();
  }
  for (const patch of [
    { changed: [0, 0], misses: [] },
    { changed: [18, 20], misses: ['a', 'b'] },
    { misses: [] },
    { statements: [19, 40] },
    { statements: [20, 39] },
    { branches: [6, 10] },
  ]) {
    const d = sample();
    Object.assign(d.proof.coverage.execution.rules, patch);
    expect(() => verify(d)).toThrow();
  }
});

test('contradictory reference branch counts cannot lower the coverage floor', () => {
  for (const queue of [true, false]) {
    for (const branches of [
      [6, 10],
      [7, 12],
    ]) {
      const data = sample(queue);
      const { packages, totals, tiers, execution } = data.proof.coverage;
      for (const row of [...packages, totals, ...tiers]) row.branchesHit = 6;
      execution.rules.branches = [6, 10];
      expect(() => verify(data)).toThrow('Regressed branches');

      data.baseline.execution.rules.branches = branches;
      expect(() => verify(data)).toThrow('Inconsistent branch results');
    }
  }
});

test('failed or incomplete prior runs cannot become the accepted reference', () => {
  for (const patch of [
    { violations: ['regression'] },
    { meta: { ranPackages: 1, failed: ['rules'], skipped: [] } },
    { meta: { ranPackages: 2, failed: [], skipped: [] } },
    { meta: { ranPackages: 1, failed: [], skipped: ['rules'] } },
  ]) {
    const d = sample();
    Object.assign(d.baseline, patch);
    expect(() => verify(d)).toThrow();
  }
});

test('require consistent totals, tiers and execution status in both reports', () => {
  for (const prior of [false, true]) {
    for (const patch of [
      { totals: { ...report('HEAD').totals, functionsFound: 3 } },
      { tiers: [{ ...report('HEAD').tiers[0], linesHit: 45 }] },
      { tiers: [] },
      { tiers: [...report('HEAD').tiers, ...report('HEAD').tiers] },
      { meta: { ranPackages: 1, failed: [], skipped: ['rules'] } },
    ]) {
      const d = sample();
      Object.assign(prior ? d.baseline : d.proof.coverage, patch);
      expect(() => verify(d)).toThrow();
    }
  }
});

test('PR and queue UI verification expires independently of other gate receipts', () => {
  for (const queue of [true, false]) {
    const data = sample(queue);
    data.target.observedAt = now - 2;
    expect(verify(data).shards).toBe(2);
    const report = data.proof.ui.page.jobs.find(
      (job) => job.name === 'ui-quality:report'
    );
    if (!report) throw new Error('Missing report fixture');
    for (const completed_at of [
      undefined,
      new Date((now - 1800) * 1000).toISOString(),
      new Date((now - 1) * 1000).toISOString(),
      new Date((now + 1) * 1000).toISOString(),
    ]) {
      Object.assign(report, { completed_at });
      expect(() => verify(data)).toThrow();
    }
  }
});
