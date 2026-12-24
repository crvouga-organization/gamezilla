import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import { requireRecord } from './checked-json';
import { jsonField, jsonString } from './json-fields';
import { stepsIn } from './workflow-shape';

const REPO_ROOT = join(import.meta.dirname, '../../../..');

function expectPrToolCacheContract(
  restore: ReturnType<typeof stepsIn>[number] | undefined,
  install: ReturnType<typeof stepsIn>[number]
): void {
  const prTools = [
    'bun',
    'node',
    'gitleaks',
    'actionlint',
    'zizmor',
    'ast-grep',
  ];
  const prToolString = prTools.join(' ');
  expect(restore?.if).toContain(`'${prToolString}'`);
  expect(install.if).toContain(`'${prToolString}'`);
  expect(install.with?.['cache']).toContain(`'${prToolString}'`);
  for (const tool of prTools)
    expect(restore?.with?.['path']).toContain(
      `~/.local/share/mise/installs/${tool}`
    );
  const prWorkflow = readFileSync(
    join(import.meta.dirname, '../../../../.github/workflows/verify-pr.yml'),
    'utf8'
  );
  expect(prWorkflow).toContain(`'${prToolString}'`);
}

// regression: mise-cache-stall-consumes-verification-budget
test('fresh runners install pinned tools without the stalled tool archive', () => {
  const setupRoot = requireRecord(
    Bun.YAML.parse(
      readFileSync(
        join(
          import.meta.dirname,
          '../../../../.github/actions/setup/action.yml'
        ),
        'utf8'
      )
    ),
    'setup action'
  );
  const setup = {
    steps: stepsIn(
      requireRecord(setupRoot['runs'], 'setup action runs'),
      'setup action'
    ),
  };
  const installs = setup.steps.filter((step) =>
    step.uses?.startsWith('jdx/mise-action@')
  );
  expect(installs).toHaveLength(1);
  const install = present(installs[0], 'installs[0]');
  expect(install.uses).toMatch(/^jdx\/mise-action@[a-f0-9]{40}$/);
  expect(install.if).toContain("steps.pr-tools.outputs.cache-hit != 'true'");
  expect(install['continue-on-error']).toBe(true);
  const fallback = setup.steps.find(
    (step) =>
      step.uses?.startsWith('actions/cache/restore@') &&
      step.if === "steps.mise.outcome == 'failure'"
  );
  expect(fallback?.with?.['fail-on-cache-miss']).toBe(true);
  expect(fallback?.with?.['path']).toBe('~/.local/share/mise');
  // regression: mise-cached-env-paths-unsupported
  const activate = setup.steps.find(
    (step) => step.name === 'Activate the restored toolchain'
  );
  expect(activate?.run).toContain(
    `mise env --json | jq -r '.PATH | split(":")[]' >> "$GITHUB_PATH"`
  );
  expect(activate?.run).not.toContain('mise env --paths');
  expect(install.with?.['install']).not.toBe(false);
  expect(install.with?.['install_args']).toBe(
    "${{ inputs.tools || '--include-lazy' }}"
  );
  expect(install.with?.['cache']).toContain("inputs.tools != ''");
  const restore = setup.steps.find(
    (step) => step.name === 'Restore PR tool binaries'
  );
  const save = setup.steps.find(
    (step) => step.name === 'Save PR tool binaries'
  );
  expect(save?.if).toContain("github.ref == 'refs/heads/main' &&");
  expect(restore?.with?.['path']).toBe(save?.with?.['path']);
  expect(restore?.with?.['key']).toContain("hashFiles('mise.toml')");
  expect(restore?.with?.['path']).not.toContain('opentofu');
  expectPrToolCacheContract(restore, install);
  expect(activate?.run).not.toContain('mise install $TOOLS');
});

test('one Nightly browser runner primes the shared PR tool archive on main', () => {
  const root = join(import.meta.dirname, '../../../../.github');
  const nightly = requireRecord(
    Bun.YAML.parse(
      readFileSync(join(root, 'workflows/verify-nightly.yml'), 'utf8')
    ),
    'nightly'
  );
  const jobs = requireRecord(nightly['jobs'], 'nightly jobs');
  const browser = requireRecord(jobs['verify-nightly-browser'], 'browser');
  const tools = stepsIn(browser, 'browser').find(
    (step) => step.uses === './.github/actions/setup'
  )?.with?.['tools'];
  expect(tools).toContain("github.job == 'verify-nightly-browser'");
  expect(tools).toContain('strategy.job-index == 0');
  expect(tools).toContain("github.ref == 'refs/heads/main'");
  expect(tools).toContain(
    "'bun node gitleaks actionlint zizmor ast-grep' || 'bun node'"
  );
});

function workspaceName(relPath: string): string | undefined {
  const match = /^((?:apps|libs|pkgs)\/[^/]+)\//.exec(relPath);
  if (!match?.[1]) return undefined;
  const manifest: unknown = JSON.parse(
    readFileSync(join(REPO_ROOT, match[1], 'package.json'), 'utf8')
  );
  return jsonString(jsonField(manifest, 'name'));
}

function invokedReleaseWorkspaces(run: string): readonly string[] {
  const names = new Set<string>();
  for (const match of run.matchAll(
    /\bbun(?:\s+run)?\s+((?:apps|libs|pkgs)\/[^\s'"]+\.ts)\b/g
  )) {
    const name = match[1] ? workspaceName(match[1]) : undefined;
    if (name) names.add(name);
  }
  if (/\bdeploy:local\s+(?:data|indexes)\b/.test(run)) {
    for (const name of [
      './',
      '@apps/stack',
      '@product/infra-secrets-server',
      '@product/app-shell-server',
    ])
      names.add(name);
  }
  if (/\bdeploy:local\s+data\b/.test(run)) {
    for (const name of [
      '@product/billing-server',
      '@product/chess-puzzle-server',
      '@apps/api',
    ])
      names.add(name);
  }
  return [...names];
}

function installFlags(command: string): {
  readonly filters: readonly string[];
  readonly production: boolean;
} {
  const filters = [...command.matchAll(/--filter(?:=|\s+)(\S+)/g)]
    .map((match) => match[1])
    .filter((value): value is string => value !== undefined);
  return { filters, production: /(?:^|\s)--production(?:\s|$)/.test(command) };
}

function deployInstallGaps(
  steps: readonly { readonly run?: string | undefined }[]
): { readonly missing: readonly string[]; readonly production: boolean } {
  const install = present(
    steps.find((step) => /(?:^|\s)bun\s+install\b/.test(step.run ?? '')),
    'bun install step'
  );
  const command = install.run ?? '';
  expect(command).toContain('--frozen-lockfile');
  expect(command).toContain('--ignore-scripts');
  const { filters, production } = installFlags(command);
  if (filters.length === 0) return { missing: [], production };
  const installed = new Set(filters);
  const missing = [
    ...new Set(
      steps.flatMap((step) => invokedReleaseWorkspaces(step.run ?? ''))
    ),
  ]
    .filter((name) => !installed.has(name))
    .sort();
  return { missing, production };
}

test('release jobs install every workspace and devDependency their scripts execute', () => {
  const deploy = requireRecord(
    Bun.YAML.parse(
      readFileSync(join(REPO_ROOT, '.github/workflows/deploy.yml'), 'utf8')
    ),
    'deploy'
  );
  const jobs = requireRecord(deploy['jobs'], 'deploy jobs');
  for (const id of ['release-integrity', 'release-data', 'release-indexes']) {
    const job = requireRecord(jobs[id], id);
    expect(deployInstallGaps(stepsIn(job, id)), id).toEqual({
      missing: [],
      production: false,
    });
  }
  expect(
    deployInstallGaps([
      {
        run: 'bun install --frozen-lockfile --ignore-scripts --production --filter @product/infra-secrets-server',
      },
      {
        run: 'bun run product/developer-tools/release-gate-harness/scripts/materialize-product-identity.ts',
      },
      { run: 'bun run deploy:local data' },
    ])
  ).toEqual({
    missing: [
      './',
      '@apps/api',
      '@apps/stack',
      '@product/billing-server',
      '@product/chess-puzzle-server',
      '@product/release-gate-harness',
      '@product/app-shell-server',
    ],
    production: true,
  });
});

test('release indexes alone populate the Bun cache used by data publication', () => {
  const deploy = requireRecord(
    Bun.YAML.parse(
      readFileSync(join(REPO_ROOT, '.github/workflows/deploy.yml'), 'utf8')
    ),
    'deploy'
  );
  const jobs = requireRecord(deploy['jobs'], 'deploy jobs');
  const tools = (id: string) =>
    present(
      stepsIn(jobs[id], id).find((step) =>
        step.uses?.startsWith('jdx/mise-action@')
      )?.with,
      id
    );
  const data = tools('release-data');
  const indexes = tools('release-indexes');
  expect(data['cache_save']).toBe(false);
  expect(data['cache']).not.toBe(false);
  expect(indexes['cache']).not.toBe(false);
  expect(indexes['cache_save']).not.toBe(false);
  expect(indexes['cache_save_post']).toBe(true);
  for (const field of ['cache_key_prefix', 'version', 'install_args']) {
    expect(data[field]).toBeDefined();
    expect(data[field]).toBe(indexes[field]);
  }
});
