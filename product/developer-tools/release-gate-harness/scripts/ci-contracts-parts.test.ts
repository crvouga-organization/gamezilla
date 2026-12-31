import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { governanceInvariantViolations } from '@platform/workspace-cli-harness/governance-violations';
import {
  jsonArrayField,
  jsonField,
  jsonRecordField,
  jsonString,
} from '@platform/workspace-cli-harness/json-fields';
import { campaignFingerprint, selectedCampaign } from './critical-campaigns';

const ROOT = join(import.meta.dirname, '../../../..');
const SCRIPTS = 'product/developer-tools/release-gate-harness/scripts/';

function runPart(part: string | undefined) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-contracts-parts-'));
  try {
    const log = join(dir, 'calls');
    const bun = join(dir, 'bun');
    writeFileSync(
      bun,
      '#!/bin/sh\necho "${CRITICAL_CAMPAIGN:-all} $*" >> "$CALLS"\n'
    );
    chmodSync(bun, 0o755);
    const { status } = spawnSync('bash', ['mise-tasks/ci-contracts'], {
      cwd: ROOT,
      env: {
        ...process.env,
        MISE_PROJECT_ROOT: ROOT,
        PATH: dir + ':' + (process.env['PATH'] ?? ''),
        CALLS: log,
        CI_CONTRACTS_PART: part,
        CRITICAL_CAMPAIGN: 'plain',
      },
    });
    const calls = existsSync(log) ? readFileSync(log, 'utf8').trim() : '';
    return { status, work: calls ? calls.split('\n').flatMap(workOf) : [] };
  } finally {
    removeTree(dir);
  }
}

const CAMPAIGNS: Readonly<Record<string, readonly string[]>> = {
  all: ['plain campaign', 'instrumented campaign'],
  plain: ['plain campaign'],
  instrumented: ['instrumented campaign'],
};

function workOf(call: string): readonly string[] {
  const [campaign = '', command, ...args] = call.split(' ');
  if (command === 'test') return args;
  expect([command, ...args]).toEqual([
    SCRIPTS + 'verify-coverage.ts',
    '--critical',
  ]);
  if (campaign !== 'all') expect(selectedCampaign(campaign)).toBeDefined();
  return CAMPAIGNS[campaign] ?? [];
}

const WORKFLOW = '.github/workflows/verify-pr.yml';
const source = readFileSync(join(ROOT, WORKFLOW), 'utf8');
const jobs = jsonRecordField(Bun.YAML.parse(source), 'jobs') ?? {};

function workflowParts(): string[] {
  return Object.values(jobs).flatMap((job) => {
    const part = jsonField(jsonField(job, 'env'), 'CI_CONTRACTS_PART');
    return typeof part === 'string' ? [part] : [];
  });
}

test('the parallel parts together run every contract test and coverage campaign exactly once', () => {
  const everything = runPart(undefined);
  expect(everything.status).toBe(0);
  expect(new Set(everything.work).size).toBe(everything.work.length);
  expect(everything.work).toContain(SCRIPTS + 'ci-contracts-parts.test.ts');
  expect(everything.work).toContain('plain campaign');
  const parts = workflowParts().map(runPart);
  expect(parts).toHaveLength(2);
  for (const { status, work } of parts) {
    expect(status).toBe(0);
    expect(work).not.toEqual([]);
  }
  expect(parts.flatMap(({ work }) => work).sort()).toEqual(
    [...everything.work].sort()
  );
});

test('an unknown part fails without running anything', () => {
  const { status, work } = runPart('contract');
  expect(status).not.toBe(0);
  expect(work).toEqual([]);
});

test('coverage refuses an unknown campaign and measures both by default', () => {
  expect(selectedCampaign(undefined)).toBeUndefined();
  expect(selectedCampaign('')).toBeUndefined();
  expect(() => selectedCampaign('partial')).toThrow('Unknown');
});

test('the required check fails unless both parts pass on the same revision and cases', () => {
  const steps = jsonArrayField(jobs['verify-end'], 'steps') ?? [];
  const verdict = jsonString(
    jsonField(
      steps.find(
        (step) =>
          jsonField(step, 'name') === 'Require pull request gate verdict'
      ),
      'run'
    )
  );
  if (!verdict) throw new Error('Missing pull request verdict');
  const passing = {
    SIZE_RESULT: 'success',
    SHARDS_RESULT: 'success',
    CONTRACTS_RESULT: 'success',
    COVERAGE_RESULT: 'success',
    CONTRACTS_CASES: 'a',
    COVERAGE_CASES: 'a',
    VERIFY_PR_SHARD: '',
  };
  const judge = (patch: Partial<typeof passing>) =>
    spawnSync('bash', ['-eo', 'pipefail', '-c', verdict], {
      env: { ...process.env, ...passing, ...patch },
    }).status;
  expect(judge({})).toBe(0);
  for (const result of ['failure', 'cancelled', 'skipped', '']) {
    expect(judge({ CONTRACTS_RESULT: result })).toBe(1);
    expect(judge({ COVERAGE_RESULT: result })).toBe(1);
  }
  expect(judge({ COVERAGE_CASES: 'b' })).toBe(1);
  expect(judge({ COVERAGE_CASES: '' })).toBe(1);
  expect(judge({ CONTRACTS_CASES: '', COVERAGE_CASES: '' })).toBe(1);
  const skipped = {
    SHARDS_RESULT: 'skipped',
    CONTRACTS_RESULT: 'skipped',
    CONTRACTS_CASES: '',
    COVERAGE_CASES: '',
    VERIFY_PR_SHARD: '1/1',
  };
  expect(judge({ ...skipped, COVERAGE_RESULT: 'skipped' })).toBe(0);
  expect(judge({ ...skipped, COVERAGE_RESULT: 'success' })).toBe(1);
});

test('governance refuses a workflow that keeps one part and drops the other', () => {
  const check = (text: string) =>
    governanceInvariantViolations({ [WORKFLOW]: text });
  expect(check(source)).toEqual([]);
  for (const [from, to] of [
    ['verify-contracts, verify-coverage]', 'verify-contracts]'],
    ['CI_CONTRACTS_PART: coverage', 'CI_CONTRACTS_PART: contracts'],
    ['${{ needs.verify-coverage.result }}', 'success'],
    ['${{ needs.verify-coverage.outputs.cases }}', 'same'],
    ['${{ needs.verify-contracts.outputs.cases }}', 'same'],
  ] as const) {
    expect(source, from).toContain(from);
    expect(check(source.replace(from, to)), from).not.toEqual([]);
  }
});

test('campaigns on separate runners share a fingerprint only for the same revision, inputs and cases', () => {
  const snapshot = { head: 'a', range: 'b...a', digest: 'c' };
  const item = '<testcase file="./suite.test.ts" name="same" line="11"/>';
  const other = item.replace('11', '19');
  const expected = campaignFingerprint(snapshot, [item, other]);
  expect(expected).toMatch(/^[0-9a-f]{64}$/);
  expect(campaignFingerprint(snapshot, [other + item])).toBe(expected);
  for (const patch of [{ head: 'x' }, { range: 'x' }, { digest: 'x' }])
    expect(
      campaignFingerprint({ ...snapshot, ...patch }, [item, other])
    ).not.toBe(expected);
  expect(campaignFingerprint(snapshot, [item])).not.toBe(expected);
  expect(() => campaignFingerprint(snapshot, [])).toThrow();
});
