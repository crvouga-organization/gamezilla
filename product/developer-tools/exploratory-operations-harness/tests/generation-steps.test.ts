import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFindingsFile } from '@product/exploratory-findings-server/findings-file';
import type { LaneReport } from '@product/exploratory-testing-harness/exploration-report';
import { readExplorationState } from '@product/exploratory-testing-harness/exploration-state';
import {
  readJsonFile,
  writeJsonFile,
} from '@product/exploratory-testing-harness/json-files';
import { mergeCommand } from '../src/merge-command';
import { planCommand } from '../src/plan-command';
import { answered, fakeGitHub, workflowRun } from './fake-github';
import { leakyPurseLane } from './leaky-purse';
import { NOW, recordedSurroundings } from './surroundings';

function scratch(): string {
  return mkdtempSync(join(tmpdir(), 'exploratory-operations-'));
}

function quietGitHub(answers: Readonly<Record<string, unknown>> = {}) {
  return fakeGitHub((args) => {
    const path = args.find((part) => part.startsWith('repos/')) ?? '';
    const found = Object.entries(answers).find(([part]) => path.includes(part));
    if (found !== undefined) return answered(found[1]);
    if (path.includes('/artifacts?')) return answered({ artifacts: [] });
    if (path.includes('/runs?')) return answered({ workflow_runs: [] });
    return path.includes('/issues?') ? answered([[]]) : null;
  });
}

test('a first generation starts fresh, on every runner, with a seed of its own', async () => {
  const folder = scratch();
  const { surroundings, outputs } = recordedSurroundings(quietGitHub().access);
  expect(
    await planCommand(
      ['--out', folder, '--shards', '3', '--minutes', '10'],
      surroundings
    )
  ).toBe(0);
  expect(outputs['shards']).toBe('[1,2,3]');
  expect(readJsonFile(join(folder, 'input.json'))).toMatchObject({
    campaign: '77-1',
    profile: 'standard',
    minutes: 10,
    shards: 3,
    known: [],
    corpus: [],
    startedAt: new Date(NOW).toISOString(),
  });
});

test('a generation is independent of other workflow queues', async () => {
  const waiting = [3, 4, 5].map((ago) =>
    workflowRun({
      path: '.github/workflows/verify-typecheck.yml',
      status: 'queued',
      conclusion: null,
      created_at: new Date(NOW - ago * 60_000).toISOString(),
    })
  );
  const { surroundings, outputs } = recordedSurroundings(
    quietGitHub({ 'status=queued': { workflow_runs: waiting } }).access
  );
  await planCommand(['--out', scratch()], surroundings);
  expect(outputs['shards']).toBe('[1,2,3,4,5,6,7,8]');
});

test('only a state that main saved is trusted', async () => {
  const artifact = (id: number, changes: object) => ({
    expired: false,
    created_at: `2026-12-22T0${String(id)}:00:00Z`,
    workflow_run: {
      id,
      repository_id: 5,
      head_repository_id: 5,
      head_branch: 'main',
      ...changes,
    },
  });
  const { access, calls } = quietGitHub({
    '/artifacts?': {
      artifacts: [
        artifact(1, {}),
        artifact(2, {}),
        artifact(3, { head_repository_id: 6 }),
        artifact(4, { head_branch: 'someone/branch' }),
      ],
    },
  });
  await expect(
    planCommand(['--out', scratch()], recordedSurroundings(access).surroundings)
  ).rejects.toThrow('no answer for run download 2');
  expect(calls.some((call) => call.startsWith('run download 3'))).toBe(false);
});

function comparisonReport({ startedAt, endedAt, findings }: LaneReport) {
  const compared = {
    source: 'finding',
    target: 'services/purse',
    reason: 'as expected',
    attempts: 1,
    judgement: null,
    elapsedMs: 9,
  };
  return {
    schema: 'fidelity-comparison',
    version: 1,
    sha: 'c'.repeat(40),
    fidelity: 'localhost',
    startedAt,
    endedAt,
    left: 0,
    comparisons: [
      {
        ...compared,
        key: 'issue 4',
        verdict: 'reproduced',
        reproduced: 1,
        fingerprint: 'e'.repeat(16),
        finding: null,
      },
      {
        ...compared,
        key: 'corpus 1',
        verdict: 'differs',
        reproduced: 0,
        fingerprint: null,
        finding: findings[0],
      },
    ],
  };
}

test('what a comparison with a real stack showed reaches the state and the publisher', async () => {
  const folder = scratch();
  const { surroundings } = recordedSurroundings(quietGitHub().access);
  await planCommand(['--out', folder, '--shards', '1'], surroundings);
  const input = join(folder, 'input.json');
  const comparison = join(folder, 'comparison.json');
  const lane = await leakyPurseLane(readJsonFile(input));
  writeJsonFile(comparison, comparisonReport(lane));
  const out = join(folder, 'merged');
  const merged = recordedSurroundings(null);
  await mergeCommand(
    [
      ...['--input', input, '--shards', join(folder, 'none'), '--out', out],
      ...['--comparison', comparison],
    ],
    merged.surroundings
  );
  const file = readFindingsFile(readJsonFile(join(out, 'findings.json')));
  expect(file.rejected).toEqual([]);
  expect(file.findings).toHaveLength(1);
  expect(merged.outputs['findings']).toBe('1');
  expect(file.comparisons).toMatchObject([
    { fingerprint: 'e'.repeat(16), fidelity: 'localhost', reproduced: 1 },
  ]);
  const state = readExplorationState(readJsonFile(join(out, 'state.json')));
  expect(state.history.recent[0]?.comparisons).toEqual({
    reproduced: 1,
    differs: 1,
  });
});

test.each([
  ['straight in the folder', 'comparison.json'],
  ['in a folder of its own', 'exploration-comparison/comparison.json'],
])('a comparison downloaded %s still reaches the state', async (_, where) => {
  const folder = scratch();
  const { surroundings } = recordedSurroundings(quietGitHub().access);
  await planCommand(['--out', folder, '--shards', '1'], surroundings);
  const input = join(folder, 'input.json');
  const lane = await leakyPurseLane(readJsonFile(input));
  const downloaded = join(folder, 'comparisons');
  writeJsonFile(join(downloaded, where), comparisonReport(lane));
  const out = join(folder, 'merged');
  await mergeCommand(
    [
      ...['--input', input, '--shards', join(folder, 'none'), '--out', out],
      ...['--comparison', downloaded],
    ],
    recordedSurroundings(null).surroundings
  );
  const state = readExplorationState(readJsonFile(join(out, 'state.json')));
  expect(state.history.recent[0]?.comparisons).toEqual({
    reproduced: 1,
    differs: 1,
  });
});

test('what the runners found becomes a state and findings that the publisher accepts', async () => {
  const folder = scratch();
  const { surroundings } = recordedSurroundings(quietGitHub().access);
  await planCommand(['--out', folder, '--shards', '2'], surroundings);
  const input = join(folder, 'input.json');
  const lane = await leakyPurseLane(readJsonFile(input));
  expect(lane.findings).toHaveLength(1);
  writeJsonFile(join(folder, 'shards/exploration-shard-1/shard-1.json'), {
    schema: 'exploration-shard',
    version: 1,
    sha: 'c'.repeat(40),
    shard: '1',
    startedAt: lane.startedAt,
    endedAt: lane.endedAt,
    yielded: false,
    lanes: [lane],
  });
  const merged = recordedSurroundings(null);
  const out = join(folder, 'merged');
  await mergeCommand(
    ['--input', input, '--shards', join(folder, 'shards'), '--out', out],
    merged.surroundings
  );
  const file = readFindingsFile(readJsonFile(join(out, 'findings.json')));
  expect(file.rejected).toEqual([]);
  expect(file.findings.map(({ report }) => report.target)).toEqual([
    'services/purse',
  ]);
  const state = readExplorationState(readJsonFile(join(out, 'state.json')));
  expect(state).toMatchObject({ generation: 1, candidates: [{}] });
  expect(Object.keys(state.sightings)).toEqual([
    file.findings[0]?.fingerprint ?? '',
  ]);
  expect(merged.printed.join('\n')).toContain(
    'no report from 1 of the runners'
  );
});

test('exploration hands validated data to an independent issue writer', () => {
  const workflows = join(import.meta.dirname, '../../../../.github/workflows');
  const verify = readFileSync(
    join(workflows, 'verify-exploratory-testing.yml'),
    'utf8'
  );
  const publish = readFileSync(
    join(workflows, 'ops-exploratory-findings.yml'),
    'utf8'
  );
  expect(verify).not.toContain('issues: write');
  expect(verify).toContain(
    'name: exploration-findings-${{ github.run_attempt }}'
  );
  expect(publish).toContain('workflows: [Verify Exploratory Testing]');
  expect(publish).toContain('runs/$RUN_ID/attempts/$ATTEMPT/jobs');
  expect(publish).toContain('exploratory-testing:report');
  expect(publish).toContain(
    'run-id: ${{ github.event.workflow_run.id || inputs.run_id }}'
  );
  expect(publish).toContain(
    'name: exploration-findings-${{ github.event.workflow_run.run_attempt || inputs.attempt }}'
  );
  expect(publish).toContain('path: ${{ runner.temp }}/exploration-findings');
  expect(publish).not.toContain(
    'ref: ${{ github.event.workflow_run.head_sha }}'
  );
  const validation = publish.indexOf(
    '.run.sha == $sha and .[0].run.url == $url'
  );
  expect(validation).toBeGreaterThan(0);
  expect(publish.indexOf('exploratory-findings.ts file')).toBeGreaterThan(
    validation
  );
});
