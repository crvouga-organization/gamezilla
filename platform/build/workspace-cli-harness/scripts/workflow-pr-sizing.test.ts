import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import { fieldOf, listItems, parseWorkflowYaml } from './workflow-yaml';

function sizingEnv(dir: string) {
  return {
    ...process.env,
    GH_EVENT: 'pull_request',
    PATH: dir + ':' + process.env['PATH'],
    GITHUB_REPOSITORY: 'owner/repo',
    RUNNER_TEMP: dir,
    GITHUB_RUN_ID: '1',
    GITHUB_OUTPUT: join(dir, 'output'),
    PREVIOUS: '',
  };
}

function sizingCommand() {
  const source = parseWorkflowYaml(
    readFileSync(
      join(import.meta.dirname, '../../../../.github/workflows/verify-pr.yml'),
      'utf8'
    ),
    'verify-pr.yml'
  );
  const job = fieldOf(source['jobs'], 'verify-size');
  const steps = listItems(fieldOf(job, 'steps'), 'steps');
  const command = fieldOf(steps[1], 'run');
  if (typeof command !== 'string') throw new Error('missing PR sizing');
  return command;
}

const PR_SIZING_CASES = [
  [1, { filename: 'README.md' }, 1, true],
  [1, { filename: 'mise.toml' }, 32],
  [
    1,
    {
      filename:
        'platform/build/workspace-cli-harness/scripts/task-runner-policy.ts',
    },
    32,
  ],
  [
    1,
    {
      filename:
        'platform/build/workspace-cli-harness/scripts/workspace-model.ts',
    },
    32,
  ],
  [
    1,
    { filename: 'platform/build/workspace-cli-harness/workspace-tools.json' },
    32,
  ],
  [
    1,
    { filename: 'platform/build/workspace-cli-harness/cache-hygiene.json' },
    1,
  ],
  [
    1,
    {
      filename: 'platform/build/srp-lint-harness/src/evaluate.ts',
    },
    32,
  ],
  [
    1,
    {
      filename:
        'platform/build/workspace-cli-harness/scripts/factory/config.ts',
    },
    1,
  ],
  [
    1,
    {
      filename:
        'platform/build/workspace-cli-harness/scripts/task-runner-policy.test.ts',
    },
    1,
  ],
  [
    1,
    {
      filename:
        'product/developer-tools/test-world-harness/scripts/spec-parts.ts',
    },
    32,
  ],
  [
    1,
    { filename: 'product/developer-tools/test-world-harness/turbo.json' },
    32,
  ],
  [1, { filename: 'product/play/specs/a.feature', status: 'removed' }, 32],
  [
    1,
    { filename: 'platform/turn-game/turn-game-shared/src/game-simulation.ts' },
    32,
  ],
  [
    1,
    {
      filename: 'other.ts',
      previous_filename: 'product/play/game-simulation-shared/src/replica.ts',
    },
    32,
  ],
  [8, { filename: 'apps/stack/src/main.tsx' }, 2],
  [
    1,
    { filename: 'platform/matchmaking/matchmaking-harness/src/system.ts' },
    1,
  ],
  [1, { filename: 'product/games/chess/chess-board-harness/src/scene.ts' }, 2],
  [
    1,
    { filename: 'product/games/quoridor/quoridor-shared/src/quoridor.ts' },
    16,
  ],
  [
    1,
    { filename: 'platform/db/storage-scenarios-harness/src/outbox-world.ts' },
    2,
  ],
  [41, { filename: 'product/profile/profile-client/tests/example.test.ts' }, 1],
  [1, { filename: 'product/profile/profile-client/src/profile.ts' }, 8],
  [
    1,
    {
      filename:
        'product/infrastructure/infra-shared/tofu/modules/object-store/main.tf',
    },
    8,
  ],
  [
    1,
    { filename: 'product/infrastructure/infra-shared/policy/git-hygiene.rego' },
    8,
  ],
  [
    1,
    {
      filename:
        'product/infrastructure/infra-shared/tofu/modules/repository/main.tf',
    },
    1,
  ],
  [
    1,
    {
      filename: 'product/play/game-puzzle-client/src/puzzle-interaction-db.ts',
    },
    16,
  ],
  [1, { filename: 'product/play/how-to-play-client/src/tour.tsx' }, 16],
  [
    1,
    { filename: 'product/spaces/space-ui-client/src/space-shell/index.tsx' },
    8,
  ],
  [1, { filename: 'product/play/game-ui-client/src/game-tile/index.tsx' }, 10],
  [101, { filename: 'README.md' }, 32],
  [399, { filename: 'apps/stack/src/main.tsx' }, 32],
  [400, { filename: 'apps/stack/src/main.tsx' }, 32],
  [1, { filename: 'README.md', previous_filename: 'docs/guide.md' }, 32],
  [1, { filename: 'SECURITY.md', previous_filename: 'README.md' }, 1, true],
] as const;

for (const [count, file, expected, solo] of PR_SIZING_CASES) {
  const path =
    'previous_filename' in file
      ? `${file.previous_filename} → ${file.filename}`
      : file.filename;
  test(`PR sizing for ${path} (file count ${String(count)})`, () => {
    const command = sizingCommand();
    const dir = mkdtempSync(join(tmpdir(), 'pr-size-'));
    try {
      writeFileSync(
        join(dir, 'gh'),
        '#!/bin/sh\ncase "$2" in */contents/bun.lock*) cat "$LOCK" ;; */contents/turbo.json*) cat "$TURBO" ;; *) echo "$FILES" ;; esac\n',
        {
          mode: 0o755,
        }
      );
      const env = {
        ...sizingEnv(dir),
        NUMBER: '1',
        COUNT: String(count),
        PR_HEAD: 'test-head',
        LOCK: join(import.meta.dirname, '../../../../bun.lock'),
        TURBO: join(import.meta.dirname, '../../../../turbo.json'),
        FILES: JSON.stringify(Array.from({ length: count }, () => file)),
      };
      expect(spawnSync('bash', ['-c', command], { env }).status).toBe(0);
      const shards = Array.from({ length: expected }, (_, index) => index + 1);
      expect(readFileSync(env.GITHUB_OUTPUT, 'utf8').trim()).toBe(
        (solo ? 'solo=true\n' : '') + 'shards=' + JSON.stringify(shards)
      );
    } finally {
      removeTree(dir);
    }
  });
}

function mockRunHistory(dir: string) {
  writeFileSync(
    join(dir, 'gh'),
    `#!/bin/sh
case "$2" in
  */compare/*) echo "$DELTA" ;;
  */actions/workflows/*) echo "$HISTORY" ;;
  */actions/runs/42/jobs*) echo "$JOBS" ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o755 }
  );
}

test('only narrow follow-ups to substantially completed runs reduce runner demand', () => {
  const command = sizingCommand().replaceAll(
    'Date.now()',
    "Date.parse('2026-01-01T00:10:00Z')"
  );
  const dir = mkdtempSync(join(tmpdir(), 'pr-follow-up-'));
  const previous = 'a'.repeat(40);
  try {
    mockRunHistory(dir);
    const file = '.github/workflows/verify-pr.yml';
    for (const [passed, change, expected, elapsed = 50] of [
      [12, { filename: file }, 4],
      [
        9,
        { filename: 'platform/build/workspace-cli-harness/scripts/verify.ts' },
        6,
      ],
      [8, { filename: file }, 32],
      [10, { filename: file }, 32, 121],
      [12, { filename: 'turbo.json' }, 32],
      [12, { filename: file, previous_filename: 'bun.lock' }, 32],
    ] as const) {
      const env = {
        ...sizingEnv(dir),
        COUNT: '101',
        PREVIOUS: previous,
        PR_HEAD: 'b'.repeat(40),
        DELTA: JSON.stringify({ status: 'ahead', files: [change] }),
        HISTORY: JSON.stringify({
          workflow_runs: [
            {
              id: 42,
              status: 'completed',
              head_sha: previous,
              created_at: '2026-01-01T00:00:00Z',
              updated_at: new Date(
                Date.UTC(2026, 0, 1, 0, 0, elapsed)
              ).toISOString(),
            },
          ],
        }),
        JOBS: JSON.stringify({
          total_count: 12,
          jobs: Array.from({ length: 12 }, (_, i) => ({
            name: 'verify:shards (' + String(i + 1) + '/12)',
            conclusion: i < passed ? 'success' : 'cancelled',
          })),
        }),
      };
      writeFileSync(env.GITHUB_OUTPUT, '');
      expect(spawnSync('bash', ['-c', command], { env }).status).toBe(0);
      expect(readFileSync(env.GITHUB_OUTPUT, 'utf8').trim()).toBe(
        'shards=' +
          JSON.stringify(Array.from({ length: expected }, (_, i) => i + 1))
      );
    }
  } finally {
    removeTree(dir);
  }
});

test('PR sizing reuses admission metadata without repeating file or lock requests', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pr-prefetch-'));
  try {
    writeFileSync(join(dir, 'gh'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    writeFileSync(
      join(dir, 'pr-files'),
      JSON.stringify([
        {
          filename:
            'product/developer-tools/test-world-harness/scripts/spec-parts.ts',
        },
      ])
    );
    writeFileSync(
      join(dir, 'pr-lock'),
      readFileSync(join(import.meta.dirname, '../../../../bun.lock'))
    );
    const env = { ...sizingEnv(dir), COUNT: '1' };
    expect(spawnSync('bash', ['-c', sizingCommand()], { env }).status).toBe(0);
    expect(readFileSync(env.GITHUB_OUTPUT, 'utf8').trim()).toBe(
      'shards=[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32]'
    );
  } finally {
    removeTree(dir);
  }
});

test('PR sizing fails conservatively when turbo.json is unavailable for workspace-cli-harness scripts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pr-lint-fallback-'));
  try {
    writeFileSync(join(dir, 'gh'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    writeFileSync(
      join(dir, 'pr-files'),
      JSON.stringify([
        {
          filename:
            'platform/build/workspace-cli-harness/scripts/factory/config.ts',
        },
      ])
    );
    writeFileSync(
      join(dir, 'pr-lock'),
      readFileSync(join(import.meta.dirname, '../../../../bun.lock'))
    );
    const env = { ...sizingEnv(dir), COUNT: '1', PR_HEAD: 'test-head' };
    expect(spawnSync('bash', ['-c', sizingCommand()], { env }).status).toBe(0);
    expect(readFileSync(env.GITHUB_OUTPUT, 'utf8').trim()).toBe(
      'shards=[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32]'
    );
  } finally {
    removeTree(dir);
  }
});

test('queue sizing compares the combined revision without PR metadata and falls back wide', () => {
  const dir = mkdtempSync(join(tmpdir(), 'queue-size-'));
  try {
    const env = {
      ...sizingEnv(dir),
      GH_EVENT: 'merge_group',
      PR_BASE: 'a'.repeat(40),
      PR_HEAD: 'b'.repeat(40),
      COUNT: '',
      NUMBER: '',
    };
    writeFileSync(
      join(dir, 'gh'),
      `#!/bin/sh
case "$2" in
  */compare/"$PR_BASE"..."$PR_HEAD"?per_page=1) echo "$COMPARE" ;;
  *) echo "$2" >> "$RUNNER_TEMP/unexpected"; exit 1 ;;
esac
`,
      { mode: 0o755 }
    );
    writeFileSync(
      join(dir, 'pr-lock'),
      readFileSync(join(import.meta.dirname, '../../../../bun.lock'))
    );
    const changed = {
      filename: 'product/games/quoridor/quoridor-shared/src/quoridor.ts',
    };
    const docs = { filename: 'README.md' };
    const comparison = {
      status: 'ahead',
      merge_base_commit: { sha: env.PR_BASE },
    };
    for (const [data, width] of [
      // The live lockfile decides this width. It must be sized, not the fallback.
      [{ files: [docs, changed] }, 'sized'],
      [{ files: [docs] }, 1],
      [{ files: [docs], status: 'diverged' }, 32],
      [{ files: [docs], merge_base_commit: { sha: 'other' } }, 32],
      [{ files: Array.from({ length: 101 }, () => docs) }, 32],
      [{}, 32],
    ] as const) {
      writeFileSync(env.GITHUB_OUTPUT, '');
      const COMPARE = JSON.stringify({ ...comparison, ...data });
      expect(
        spawnSync('bash', ['-c', sizingCommand()], { env: { ...env, COMPARE } })
          .status
      ).toBe(0);
      const output = readFileSync(env.GITHUB_OUTPUT, 'utf8');
      if (width === 'sized') {
        const shards: unknown = JSON.parse(
          /^shards=(\[[\d,]+\])\n$/.exec(output)?.[1] ?? '[]'
        );
        expect(Array.isArray(shards) && shards.length).toBeWithin(2, 32);
        continue;
      }
      expect(output).toBe(
        (width === 1 ? 'solo=true\n' : '') +
          'shards=' +
          JSON.stringify(Array.from({ length: width }, (_, i) => i + 1)) +
          '\n'
      );
    }
    expect(() => readFileSync(join(dir, 'unexpected'))).toThrow();
  } finally {
    removeTree(dir);
  }
});

function lockFixture(dir: string) {
  const path = 'apps/stack';
  const lock = {
    lockfileVersion: 2,
    workspaces: { '': { name: 'root' }, [path]: { name: '@apps/stack' } },
    packages: { external: ['pkg@1'] },
  };
  const deps = {
    name: '@apps/stack',
    dependencies: { other: 'workspace:*' },
  };
  const narrow = {
    ...lock,
    workspaces: { ...lock.workspaces, [path]: deps },
  };
  const files = [
    { filename: 'bun.lock', status: 'modified' },
    { filename: path + '/package.json' },
  ];
  writeFileSync(join(dir, 'pr-files'), JSON.stringify(files));
  writeFileSync(
    join(dir, 'gh'),
    '#!/bin/sh\ncase "$2" in */contents/bun.lock?ref=base) echo "$BASE" ;; *) exit 1 ;; esac\n',
    { mode: 0o755 }
  );
  const env = {
    ...sizingEnv(dir),
    PR_HEAD: 'head',
    PR_BASE: 'base',
    COUNT: '2',
    BASE: JSON.stringify(lock),
  };
  return { env, lock, narrow };
}

test('only verified workspace manifest edits avoid global lockfile sizing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lock-size-'));
  try {
    const { env, lock, narrow } = lockFixture(dir);
    for (const [head, width] of [
      [narrow, 8],
      [{ ...narrow, packages: { external: ['pkg@2'] } }, 32],
      [
        {
          ...narrow,
          workspaces: { ...narrow.workspaces, '': { name: 'other' } },
        },
        32,
      ],
      [
        {
          ...narrow,
          workspaces: { ...narrow.workspaces, 'apps/api': { name: 'new' } },
        },
        32,
      ],
      [lock, 32],
      [{}, 32],
    ] as const) {
      writeFileSync(join(dir, 'pr-lock'), JSON.stringify(head));
      writeFileSync(env.GITHUB_OUTPUT, '');
      expect(spawnSync('bash', ['-c', sizingCommand()], { env }).status).toBe(
        0
      );
      expect(readFileSync(env.GITHUB_OUTPUT, 'utf8')).toBe(
        'shards=' +
          JSON.stringify(Array.from({ length: width }, (_, i) => i + 1)) +
          '\n'
      );
    }
  } finally {
    removeTree(dir);
  }
});

test('medium fanout takes 16 runners, dense harnesses keep the wide matrix', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fanout-'));
  try {
    const env = { ...sizingEnv(dir), COUNT: '1', PR_HEAD: 'head' };
    writeFileSync(
      join(dir, 'pr-files'),
      JSON.stringify([{ filename: 'apps/dev/src/main.ts' }])
    );
    for (const [total, width] of [
      [60, 16],
      [39, 32],
    ] as const) {
      const dependents = Array.from({ length: total }, (_, i) => [
        'apps/p' + String(i),
        {
          name: '@apps/p' + String(i) + (i < 36 ? '-harness' : ''),
          dependencies: { '@apps/dev': 'workspace:*' },
        },
      ]);
      const workspaces = {
        'apps/dev': { name: '@apps/dev' },
        ...Object.fromEntries(dependents),
      };
      writeFileSync(join(dir, 'pr-lock'), JSON.stringify({ workspaces }));
      writeFileSync(env.GITHUB_OUTPUT, '');
      expect(spawnSync('bash', ['-c', sizingCommand()], { env }).status).toBe(
        0
      );
      expect(readFileSync(env.GITHUB_OUTPUT, 'utf8')).toBe(
        'shards=' +
          JSON.stringify(Array.from({ length: width }, (_, i) => i + 1)) +
          '\n'
      );
    }
  } finally {
    removeTree(dir);
  }
});
