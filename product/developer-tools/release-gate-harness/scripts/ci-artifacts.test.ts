import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { removeTree } from '@platform/fs-server/remove-tree';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { ArtifactsApi } from '@platform/workspace-cli-harness/ci-artifacts';
import {
  deleteArtifacts,
  downloadArtifact,
  listArtifacts,
  readArtifactZip,
} from '@platform/workspace-cli-harness/ci-artifacts';
import { fakeArtifactsApi } from '@platform/workspace-cli-harness/ci-artifacts-fake';
import { governanceInvariantViolations } from '@platform/workspace-cli-harness/governance-violations';
import {
  isRecord,
  type JsonRecord,
  parseJson,
} from '@platform/workspace-cli-harness/json-narrow';
import {
  assertPrRun,
  remainingSeconds,
} from '@platform/workspace-cli-harness/turbo-ci-run';
import {
  fieldOf,
  listItems,
  parseWorkflowYaml,
  recordEntries,
} from '@platform/workspace-cli-harness/workflow-yaml';
import {
  addedLines,
  coverageRange,
  intersectsChanges,
} from '@product/test-world-harness/critical-measures';
import fc from 'fast-check';
import { executionFailures, verifiedMutantCount } from './coverage-thresholds';

const REPO = join(import.meta.dirname, '../../../..');
const WORKFLOWS = join(REPO, '.github/workflows');
const UPLOAD =
  'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9';
const DOWNLOAD =
  'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333';

type Step = {
  readonly uses: string | undefined;
  readonly with: Readonly<Record<string, unknown>> | undefined;
  readonly 'continue-on-error': unknown;
};

function stepOf(value: unknown): Step {
  const uses = fieldOf(value, 'uses');
  const inputs = fieldOf(value, 'with');
  return {
    uses: typeof uses === 'string' ? uses : undefined,
    with: isRecord(inputs) ? inputs : undefined,
    'continue-on-error': fieldOf(value, 'continue-on-error'),
  };
}

function workflowSteps(): { file: string; step: Step }[] {
  return readdirSync(WORKFLOWS)
    .filter((file) => /\.ya?ml$/.test(file))
    .flatMap((file) =>
      recordEntries(
        parseWorkflowYaml(readFileSync(join(WORKFLOWS, file), 'utf8'), file)[
          'jobs'
        ],
        'jobs'
      ).flatMap(([, job]) =>
        listItems(fieldOf(job, 'steps') ?? [], 'steps').map((step) => ({
          file,
          step: stepOf(step),
        }))
      )
    );
}

function tree(directory: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return [
          path.slice(directory.length + 1).replaceAll('\\', '/'),
          readFileSync(path, 'utf8'),
        ];
      })
      .sort(([a], [b]) => (present(a, 'a') < present(b, 'b') ? -1 : 1))
  );
}

const RERUN_FIXTURES = [
  {
    runId: '42',
    id: 11,
    name: 'observability-traces-42-0',
    files: { 'trace.txt': 'old' },
  },
  {
    runId: '42',
    id: 12,
    name: 'observability-traces-42-0',
    files: { 'trace.txt': 'new' },
  },
  {
    runId: '42',
    id: 13,
    name: 'observability-traces-42-1',
    files: { 'a/trace.txt': '1' },
  },
  {
    runId: '42',
    id: 14,
    name: 'observability-traces-42-2',
    files: { x: 'gone' },
    expired: true,
  },
  {
    runId: '43',
    id: 15,
    name: 'observability-traces-43-0',
    files: { 'trace.txt': 'other' },
  },
];

async function downloadEach(
  api: ArtifactsApi,
  names: readonly string[],
  out: string
): Promise<void> {
  for (const name of names)
    expect(
      await downloadArtifact({
        api,
        runId: '42',
        name,
        directory: join(out, name),
      })
    ).toBe(true);
}

// regression: github-artifact-download-attempt-selection
test('a rerun’s newest attempt of a name wins, every artifact downloads into its own directory, and only that run', async () => {
  const api = fakeArtifactsApi(RERUN_FIXTURES);
  const names = await listArtifacts({
    api,
    runId: '42',
    prefix: 'observability-traces-',
  });
  expect(names).toEqual([
    'observability-traces-42-0',
    'observability-traces-42-1',
  ]);
  const out = mkdtempSync(join(tmpdir(), 'ci-artifacts-all-'));
  try {
    await downloadEach(api, names, out);
    expect(tree(out)).toEqual({
      'observability-traces-42-0/trace.txt': 'new',
      'observability-traces-42-1/a/trace.txt': '1',
    });
    expect(
      await downloadArtifact({
        api,
        runId: '42',
        name: 'verify-plan',
        directory: join(out, 'missing'),
      })
    ).toBe(false);
    expect(existsSync(join(out, 'missing'))).toBe(false);
  } finally {
    removeTree(out, { whenLocked: 'leave' });
  }
});

test('names and runs cannot escape their scope', async () => {
  const api = fakeArtifactsApi([]);
  for (const name of ['', '../x', 'a/b', '.hidden'])
    await expect(
      downloadArtifact({ api, runId: '1', name, directory: tmpdir() })
    ).rejects.toThrow('Invalid artifact name');
  for (const runId of ['', '1/2', '../1'])
    await expect(
      listArtifacts({ api, runId, prefix: 'verify-' })
    ).rejects.toThrow('Invalid run ID');
});

function githubVisibility(global: JsonRecord): unknown {
  const github = global['github'];
  const settings = isRecord(github) ? github['settings'] : undefined;
  return isRecord(settings) ? settings['visibility'] : undefined;
}

function expectUploadStep({ file, step }: { file: string; step: Step }): void {
  const name = String(step.with?.['name']);
  const transfer =
    /^(verify-(plan|results|evidence)|release-verdict|release-version)/.test(
      name
    );
  expect({ file, name, uses: step.uses, with: step.with }).toEqual({
    file,
    name,
    uses: UPLOAD,
    with: {
      ...step.with,
      'retention-days': transfer ? 1 : 3,
      overwrite: true,
      'include-hidden-files': true,
      // regression: throughput-diagnostic-artifact-contract
      'if-no-files-found': [
        'pr-load-${{ matrix.revision }}',
        'release-version',
        'ui-quality-bundle-${{ github.run_id }}-${{ github.run_attempt }}',
        'ui-quality-shard-${{ github.run_id }}-${{ github.run_attempt }}-${{ matrix.shard }}',
        'ui-quality-report-${{ github.run_id }}-${{ github.run_attempt }}',
        'factory-measures-${{ github.run_id }}-${{ github.run_attempt }}-${{ strategy.job-index || 0 }}',
        'critical-coverage-${{ github.run_id }}-${{ github.run_attempt }}',
      ].includes(name)
        ? 'error'
        : 'ignore',
    },
  });
  expect({
    name,
    bestEffort: step['continue-on-error'] === true,
  }).toEqual({
    name,
    bestEffort: /^(observability-traces|turbo-summary|health-alerts)-/.test(
      name
    ),
  });
}

// regression: artifact-storage-quota-exhausted
// regression: github-download-artifact-node20
// regression: ci-artifact-upload-r2-same-object-throttle
// regression: nightly-browser-reports-not-uploaded
test('every artifact step is a pinned node24 action that replaces its name, keeps hidden report paths and expires within days', () => {
  const global = parseJson(
    readFileSync(
      join(REPO, 'product/infrastructure/infra-shared/tofu/global.tfvars.json'),
      'utf8'
    ),
    isRecord,
    'global.tfvars.json'
  );
  expect(githubVisibility(global)).toBe('public');
  const steps = workflowSteps();
  const uploads = steps.filter(({ step }) =>
    step.uses?.startsWith('actions/upload-artifact@')
  );
  expect(uploads.length).toBeGreaterThan(0);
  for (const upload of uploads) expectUploadStep(upload);
  for (const { step } of steps.filter(({ step }) =>
    step.uses?.startsWith('actions/download-artifact@')
  ))
    expect(step.uses).toBe(DOWNLOAD);
  const browser = uploads.find(({ step }) =>
    String(step.with?.['name']).startsWith('verify-nightly-browser-')
  );
  expect(String(browser?.step.with?.['path'])).toContain(
    'apps/*/.cache/harness-report'
  );
  for (const file of readdirSync(WORKFLOWS))
    expect({
      file,
      bucket:
        /CI_ARTIFACTS_|ci-artifacts-run|ci-artifacts\.ts (--best-effort )?upload/.test(
          readFileSync(join(WORKFLOWS, file), 'utf8')
        ),
    }).toEqual({ file, bucket: false });
});

// regression: verify-artifact-cleanup-partial-pagination
test('a failed listing deletes nothing', async () => {
  const fake = fakeArtifactsApi([
    { runId: '1', id: 1, name: 'verify-plan', files: { 'plan.payload': 'p' } },
  ]);
  const failing: ArtifactsApi = {
    ...fake,
    list: async () => {
      throw new Error('gh api --paginate failed: unexpected end of JSON input');
    },
  };
  await expect(
    deleteArtifacts({ api: failing, runId: '1', prefix: 'verify-' })
  ).rejects.toThrow('unexpected end of JSON input');
  expect(fake.removed).toEqual([]);
});

// regression: verify-artifact-property-shell-starts
test('cleanup deletes every listed transfer exactly once, including none, and keeps the rest', async () => {
  await assertProperty(
    'ci-artifacts-delete',
    fc.asyncProperty(
      fc.uniqueArray(fc.nat({ max: 1_000_000 }), { maxLength: 150 }),
      async (ids) => {
        const api = fakeArtifactsApi([
          ...ids.map((id) => ({
            runId: '5',
            id: id + 10,
            name: `verify-evidence-${String(id)}`,
            files: { 'e.tar.gz': 'e' },
          })),
          { runId: '5', id: 1, name: 'observability-traces-5-0', files: {} },
          { runId: '6', id: 2, name: 'verify-plan', files: {} },
        ]);
        expect(
          await deleteArtifacts({ api, runId: '5', prefix: 'verify-' })
        ).toBe(ids.length);
        expect([...api.removed].sort((a, b) => a - b)).toEqual(
          ids.map((id) => id + 10).sort((a, b) => a - b)
        );
        expect(
          api
            .live()
            .map(({ name }) => name)
            .sort()
        ).toEqual(['observability-traces-5-0', 'verify-plan']);
      }
    ),
    { examples: [[[]]] }
  );
});

// regression: release-verification-artifact-http-503
test('a gateway outage during the prerequisite ZIP transfer preserves the shard input', async () => {
  const response = Buffer.from('prerequisite ZIP');
  const sleeps: number[] = [];
  const read = () => {
    if (!sleeps.length) throw new Error('gh: HTTP 503');
    return response;
  };
  const pause = async (ms: number) => sleeps.push(ms);
  expect(await readArtifactZip(read, pause)).toBe(response);
  expect(sleeps).toEqual([1000]);
  await expect(
    readArtifactZip(() => {
      throw new Error('gh: HTTP 404');
    }, pause)
  ).rejects.toThrow('404');
  expect(sleeps).toEqual([1000]);
});

test('instrumentation gates require measurements even when no statements changed', () => {
  expect(intersectsChanges(4, 9, new Set([7]))).toBe(true);
  expect(intersectsChanges(4, 9, new Set([3, 10]))).toBe(false);
  const name = '@platform/glicko2-shared';
  const exact = {
    statements: [69, 72],
    branches: [20, 22],
    changed: [19, 20],
    misses: ['rating.ts#1'],
  } as const;
  const issues = (row: Parameters<typeof executionFailures>[0][string]) =>
    executionFailures({ [name]: row }).filter((issue) => issue.includes(name));
  expect(issues(exact)).toEqual([]);
  for (const change of [
    { statements: [68, 72] },
    { branches: [0, 0] },
    { branches: [19, 22] },
    { changed: [18, 20] },
    { changed: [20, 20] },
    { changed: [Number.NaN, 20] },
  ] as const)
    expect(issues({ ...exact, ...change })).toHaveLength(1);
  expect(executionFailures({}).length).toBeGreaterThanOrEqual(14);
  expect(
    addedLines('@@ -1,0 +1,3 @@\n@@ -12 +15 @@ deleted\n@@ -15,2 +18,0 @@')
  ).toEqual(new Set([1, 2, 3, 15]));
});

test('diff lines use the actual tested merge tree and refuse unrelated parents or a stale queue candidate', () => {
  const base = '1'.repeat(40);
  const head = '2'.repeat(40);
  const merge = '3'.repeat(40);
  const env = {
    PR_BASE: base,
    PR_HEAD: head,
    GITHUB_EVENT_NAME: 'pull_request',
    GITHUB_SHA: merge,
  };
  const parents = base + ' ' + head;
  expect(coverageRange(env, merge, parents)).toBe(base + '..' + merge);
  for (const wrong of ['', head, head + ' ' + base, base + ' ' + merge])
    expect(() => coverageRange(env, merge, wrong)).toThrow();
  expect(() => coverageRange(env, head, parents)).toThrow();
  const queue = { ...env, GITHUB_EVENT_NAME: 'merge_group', GITHUB_SHA: head };
  expect(coverageRange(queue, head, base)).toBe(base + '...' + head);
  expect(() =>
    coverageRange({ ...queue, PR_HEAD: merge }, head, base)
  ).toThrow();
  expect(() =>
    coverageRange({ GITHUB_EVENT_NAME: 'merge_group' }, head, base)
  ).toThrow();
});

test('each mutation needs a distinct observed kill and an intact campaign', () => {
  expect(
    verifiedMutantCount({ total: 2, killed: ['x', 'y'] }, ['x', 'y'])
  ).toBe(2);
  for (const row of [
    null,
    {},
    { total: 1, killed: ['x'] },
    { total: 3, killed: ['x', 'y'] },
    { total: 2, killed: ['x', 'x'] },
    { total: 2, killed: ['x', 'unrelated'] },
    { total: 2, killed: ['x', ' '] },
    { total: 2, killed: ['x', false] },
  ]) {
    expect(() => verifiedMutantCount(row, ['x', 'y'])).toThrow();
  }
});

test('PR verification requires execution on both the matrix and single runner paths', () => {
  const path = '.github/workflows/verify-pr.yml';
  const text = readFileSync(join(REPO, path), 'utf8');
  expect(governanceInvariantViolations({ [path]: text })).toEqual([]);
  for (const [from, to] of [
    ['turbo-ci-run.ts verify:ci', 'turbo-ci-run.ts verify:ci --plan'],
    ['turbo-ci-run.ts verify:ci', 'turbo-ci-run.ts verify:ci || true'],
    ['shell: ci-budget-shell {0}', 'shell: bash'],
    ["VERIFY_DEADLINE_SECONDS: '300'", "VERIFY_DEADLINE_SECONDS: '300s'"],
    ["VERIFY_DEADLINE_SECONDS: '300'", "# VERIFY_DEADLINE_SECONDS: '300'"],
    ["VERIFY_DEADLINE_SECONDS: '300'", "VERIFY_DEADLINE_SECONDS: '301'"],
    ['run: *gate', 'run: echo complete'],
    ['env: *gate-env', 'env: {}'],
    [
      'name: Run the pull request gate',
      'name: Run the pull request gate\n        if: false',
    ],
    ["if: env.VERIFY_PR_SHARD == '1/1'", 'if: false'],
    ['VERIFY_CI_STAGE: pr', 'VERIFY_CI_STAGE: release'],
    [
      'VERIFY_PROFILE: release',
      'VERIFY_PROFILE: release\n  VERIFY_TIME_LIMITS: off',
    ],
    [
      'VERIFY_PROFILE: release',
      'VERIFY_PROFILE: release\n  VERIFY_DEPLOYMENT: true',
    ],
    [
      'needs: [verify-size, verify-shards, verify-contracts, verify-coverage]',
      'needs: [verify-size, verify-contracts, verify-coverage]',
    ],
    [
      'needs: [verify-size, verify-shards, verify-contracts, verify-coverage]',
      'needs: [verify-size, verify-shards, verify-coverage]',
    ],
    [
      'SHARDS_RESULT: ${{ needs.verify-shards.result }}',
      'SHARDS_RESULT: success',
    ],
    [
      'CONTRACTS_RESULT: ${{ needs.verify-contracts.result }}',
      'CONTRACTS_RESULT: success',
    ],
  ] as const) {
    const changed = text.replace(from, to);
    expect(changed, from).not.toBe(text);
    expect(
      governanceInvariantViolations({ [path]: changed }),
      from
    ).not.toEqual([]);
  }
});

test('PR runs reject disabled deadlines, narrowed work and non-executing flags', () => {
  const local = {
    VERIFY_CI_STAGE: 'pr',
    VERIFY_PROFILE: 'release',
    VERIFY_DEADLINE_SECONDS: '300',
  };
  const hosted = {
    ...local,
    GITHUB_EVENT_NAME: 'pull_request',
    VERIFY_PR_SHARD: '1/2',
  };
  const args = ['verify:ci'];
  assertPrRun(local, args);
  assertPrRun(hosted, args);
  assertPrRun({ VERIFY_TIME_LIMITS: 'off' }, ['verify']);
  const load = { ...local, VERIFY_DEADLINE_SECONDS: '1500' };
  assertPrRun(load, ['tc', 'lint', 'test']);
  const huge = '9'.repeat(16);
  const invalidLimits = ['', '0', '300s', '300.5', '+300', '301', huge];
  for (const env of [local, hosted]) {
    for (const value of invalidLimits)
      expect(() =>
        assertPrRun({ ...env, VERIFY_DEADLINE_SECONDS: value }, args)
      ).toThrow();
    for (const flag of ['--plan', '--restore-outputs', '--filter=foo', '--dry'])
      expect(() => assertPrRun(env, [...args, flag])).toThrow();
    for (const override of [
      { VERIFY_TIME_LIMITS: 'off' },
      { QUINT_VERIFY_TIME_SCALE: '2' },
      { VERIFY_DEPLOYMENT: 'true' },
      { VERIFY_PROFILE: 'fast' },
    ])
      expect(() => assertPrRun({ ...env, ...override }, args)).toThrow();
  }
  expect(() =>
    assertPrRun({ ...local, VERIFY_PR_SHARD: '1/2' }, args)
  ).toThrow();
  expect(() => assertPrRun({ ...hosted, VERIFY_PR_SHARD: '' }, args)).toThrow();
  expect(() =>
    assertPrRun({ ...hosted, VERIFY_CI_STAGE: 'release' }, args)
  ).toThrow();
  expect(() => assertPrRun(hosted, ['tc'])).toThrow();
});

test('planning and preparation consume the deadline even with a warm cache', () => {
  expect(remainingSeconds(120, 14750)).toBe(105.25);
  expect(() => remainingSeconds(120, 120000)).toThrow();
  expect(() => remainingSeconds(120, 120001)).toThrow();
  expect(remainingSeconds(Infinity, 120001)).toBe(Infinity);
});
