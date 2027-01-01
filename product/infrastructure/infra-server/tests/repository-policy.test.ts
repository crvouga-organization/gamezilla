import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findWorkspaceRoot } from '@platform/fs-server/workspaces';
import {
  dict,
  either,
  type Infer,
  list,
  optional,
  parseShape,
  shape,
  text,
} from '@product/infra-server/wire-shape';
import { GLOBAL } from '@product/infra-shared/global';
import { evaluate } from '@product/infra-shared/hcl-eval';
import { parseConfig, parseExpression } from '@product/infra-shared/hcl-parse';
import { sourceFiles } from '@product/infra-shared/infra-source';

const TOFU = join(import.meta.dirname, '../../infra-shared/tofu');
const repository = readFileSync(
  join(TOFU, 'modules/repository/main.tf'),
  'utf8'
);
const actions = readFileSync(
  join(TOFU, 'modules/repository/actions.tf'),
  'utf8'
);
const imports = readFileSync(join(TOFU, 'stacks/bootstrap/imports.tf'), 'utf8');

function expectNoRequiredChecks() {
  const main = repository
    .split('resource "github_repository_ruleset" "main"')[1]
    ?.split('resource "')[0];
  expect(main).toBeDefined();
  expect(main).not.toMatch(
    /pull_request|required_code_scanning|required_status_checks|merge_queue/
  );
}

// regression: repository-ruleset-solo-approval
test('main permits direct fast-forward integration and refuses deletion and force-pushes', () => {
  expect(repository).toMatch(/resource "github_repository_ruleset" "main"/);
  for (const rule of [
    'creation',
    'deletion',
    'non_fast_forward',
    'required_linear_history',
  ]) {
    expect(repository).toMatch(new RegExp(`${rule}\\s*=\\s*true`));
  }
  expect(repository).toMatch(/include\s*=\s*\["refs\/heads\/main"\]/);
  expect(repository).toMatch(/enforcement\s*=\s*"active"/);
  expectNoRequiredChecks();
  const bypasses = [...repository.matchAll(/bypass_actors\s*\{([^}]*)\}/g)].map(
    (match) => match[1]?.replace(/\s+/g, ' ').trim()
  );
  expect(bypasses).toEqual([
    'actor_id = 5 actor_type = "RepositoryRole" bypass_mode = "always"',
  ]);
  expect(repository).not.toMatch(/resource "github_branch_protection"/);
});

// regression: cd-admin-verification-bypass
test('main has no bypass actor and deployment environments cannot bypass protection', () => {
  const main = repository
    .split('resource "github_repository_ruleset" "main"')[1]
    ?.split('resource "github_repository_ruleset"')[0];
  expect(main).toBeDefined();
  expect(main).not.toMatch(/bypass_actors\s*\{/);
  expect(actions).toMatch(/can_admins_bypass\s*=\s*false/);
});

test('squash-only linear history and disposable heads remain compatible with main protection', () => {
  expect(repository).toMatch(/allow_merge_commit\s*=\s*false/);
  expect(repository).toMatch(/allow_squash_merge\s*=\s*true/);
  expect(repository).toMatch(/allow_rebase_merge\s*=\s*false/);
  expect(repository).toMatch(/delete_branch_on_merge\s*=\s*true/);
  expect(repository).toMatch(/branch\s*=\s*"main"/);
});

// regression: disabled-squash-settings-drift
test('squash and disabled merge-commit metadata match the values GitHub retains', () => {
  expect(repository).toMatch(/squash_merge_commit_title\s*=\s*"PR_TITLE"/);
  expect(repository).toMatch(/squash_merge_commit_message\s*=\s*"PR_BODY"/);
  expect(repository).toMatch(/merge_commit_title\s*=\s*"PR_TITLE"/);
  expect(repository).toMatch(/merge_commit_message\s*=\s*"PR_BODY"/);
});

// regression: repository-policy-refuses-auto-merge
test('the declared merge settings pass the bootstrap repository policy', () => {
  const setting = (name: string): boolean => {
    const value = repository.match(
      new RegExp(`\\b${name}\\s*=\\s*(true|false)`)
    )?.[1];
    expect(value, name).toBeDefined();
    return value === 'true';
  };
  const after = Object.fromEntries(
    [
      'allow_auto_merge',
      'delete_branch_on_merge',
      'allow_merge_commit',
      'allow_squash_merge',
      'allow_rebase_merge',
    ].map((name) => [name, setting(name)])
  );
  expect(after['allow_auto_merge']).toBe(true);
  const conftest = Bun.spawnSync(['mise', 'which', 'conftest'])
    .stdout.toString()
    .trim();
  const verdict = (settings: Record<string, boolean>) =>
    spawnSync(
      conftest,
      ['test', '--policy', join(TOFU, '../policy'), '--namespace', 'main', '-'],
      {
        input: JSON.stringify({
          resource_changes: [
            {
              address: 'module.repository.github_repository.this',
              mode: 'managed',
              type: 'github_repository',
              change: { actions: ['update'], after: settings },
            },
          ],
        }),
        encoding: 'utf8',
      }
    );
  const declared = verdict(after);
  expect(declared.status, declared.stdout).toBe(0);
  expect(verdict({ ...after, allow_merge_commit: true }).status).not.toBe(0);
});

test('only descriptive metadata may drift without a plan', () => {
  expect(repository).toMatch(/ignore_changes\s*=\s*\[description, topics\]/);
  for (const name of Object.keys(GLOBAL.github.settings)) {
    if (name === 'allow_forking') continue;
    expect(repository).toMatch(
      new RegExp(`${name}\\s*=\\s*var.settings.${name}`)
    );
  }
  expect(repository).toMatch(/prevent_destroy\s*=\s*true/);
  expect(GLOBAL.global_imports?.github_repository).toBe(GLOBAL.github.repo);
});

// regression: bootstrap-user-owned-forking
test('repository ownership controls whether allow_forking is sent', () => {
  expect(GLOBAL.github.owner_is_organization).toBe(true);
  expect(GLOBAL.github.settings.allow_forking).toBe(true);
  expect(repository).toMatch(
    /allow_forking\s*=\s*var\.owner_is_organization \? var\.settings\.allow_forking : null/
  );
  const bootstrap = readFileSync(
    join(TOFU, 'stacks/bootstrap/main.tf'),
    'utf8'
  );
  expect(bootstrap).toMatch(
    /owner_is_organization\s*=\s*var\.github\.owner_is_organization/
  );
});

// regression: github-security-unsupported-fields
test('security configuration excludes fields the pinned provider cannot read or write', () => {
  expect(repository).not.toMatch(/\bcode_security\s*\{/);
  expect(repository).not.toMatch(
    /\bsecret_scanning_non_provider_patterns\s*\{/
  );
  expect(repository).toMatch(/\bsecret_scanning\s*\{/);
  expect(repository).toMatch(/\bsecret_scanning_push_protection\s*\{/);
});

test('only main may deploy to production and mobile release environments, and a branch Health run stays outside it', () => {
  const bootstrap = readFileSync(
    join(TOFU, 'stacks/bootstrap/main.tf'),
    'utf8'
  );
  expect(bootstrap).toMatch(
    /main_only_environments\s*=\s*\["production",\s*"mobile-internal",\s*"mobile-production"\]/
  );
  expect(actions).toMatch(/custom_branch_policies\s*=\s*true/);
  expect(actions).toMatch(
    /resource "github_repository_environment_deployment_policy" "main" \{[^}]*branch_pattern\s*=\s*"main"/
  );
  expect(imports).toContain(
    'module.repository.github_repository_environment_deployment_policy.main["production"]'
  );
  expect(imports).toContain(
    'module.repository.github_repository_environment_deployment_policy.main["mobile-internal"]'
  );
  const health = readFileSync(
    join(
      import.meta.dirname,
      '../../../../.github/workflows/verify-health.yml'
    ),
    'utf8'
  );
  for (const line of health.match(/^\s*environment: .*$/gm) ?? [])
    if (line.includes("'production'"))
      expect(line).toContain("github.ref == 'refs/heads/main'");
});

test('a public repository exposes no wiki or classic projects', () => {
  expect(GLOBAL.github.settings.has_wiki).toBe(false);
  expect(GLOBAL.github.settings.has_projects).toBe(false);
  expect(GLOBAL.github.settings.has_discussions).toBe(false);
});

// regression: declared-visibility-publishes-repository
test('the repository is public only by its own declared edit, and is then scanned for secrets', () => {
  expect(['private', 'public']).toContain(GLOBAL.github.settings.visibility);
  for (const setting of ['secret_scanning', 'secret_scanning_push_protection'])
    expect(repository).toMatch(
      new RegExp(
        `\\b${setting}\\s*\\{\\s*status\\s*=\\s*var\\.settings\\.visibility == "public" \\? "enabled" : "disabled"`
      )
    );
  expect(actions).toMatch(/sha_pinning_required\s*=\s*true/);
  for (const resource of [
    'github_repository_vulnerability_alerts',
    'github_repository_dependabot_security_updates',
  ])
    expect(actions).toMatch(
      new RegExp(`resource "${resource}" "this" \\{[^}]*enabled\\s*=\\s*true`)
    );
});

// regression: actions-pull-request-approval-refused-by-owner
test('Actions cannot approve PRs and only the protected repair publisher mints PR write access', () => {
  expect(actions).toMatch(/can_approve_pull_request_reviews\s*=\s*false/);
  const directory = join(TOFU, '../../../../.github/workflows');
  for (const file of readdirSync(directory)) {
    const source = readFileSync(join(directory, file), 'utf8');
    const workflow: unknown = Bun.YAML.parse(source);
    const serialized = JSON.stringify(workflow);
    expect(serialized, file).not.toMatch(
      /"pull-requests":"write"|"permissions":"write-all"/
    );
    const grants =
      serialized.match(/"permission-pull-requests":"write"/g) ?? [];
    if (file !== 'ops-agent-assignment.yml') {
      expect(grants, file).toHaveLength(0);
      continue;
    }
    expect(grants).toHaveLength(1);
    expect(workflow).toMatchObject({
      jobs: {
        publish: {
          environment: 'factory',
          needs: ['assign', 'propose'],
          permissions: { 'pull-requests': 'read' },
          steps: expect.arrayContaining([
            expect.objectContaining({
              id: 'app',
              uses: expect.stringMatching(
                /^actions\/create-github-app-token@[a-f0-9]{40}$/
              ),
              with: {
                'app-id': '${{ vars.AGENT_APP_ID }}',
                'private-key': '${{ secrets.AGENT_APP_PRIVATE_KEY }}',
                'permission-contents': 'write',
                'permission-pull-requests': 'write',
              },
            }),
          ]),
        },
      },
    });
  }
});

test('Actions has read defaults and existing configuration is adopted', () => {
  expect(actions).toMatch(/default_workflow_permissions\s*=\s*"read"/);
  expect(actions).not.toMatch(
    /resource "github_actions_(?:environment_)?secret"/
  );
  for (const address of [
    'github_branch_default.main',
    'github_actions_repository_permissions.this',
    'github_workflow_repository_permissions.this',
    'github_repository_vulnerability_alerts.this',
    'github_repository_dependabot_security_updates.this',
    'github_repository_environment.this[each.value]',
  ]) {
    expect(imports).toContain(`module.repository.${address}`);
  }
  expect(GLOBAL.global_imports?.github_variables ?? []).toEqual([]);
});

const policyJob = shape({
  needs: optional(either(text, list(text))),
  if: optional(text),
  environment: optional(text),
  concurrency: optional(shape({ group: text })),
  steps: optional(list(shape({ run: optional(text), if: optional(text) }))),
});

type PolicyJob = Infer<typeof policyJob>;

function workflow(name: string): Readonly<Record<string, PolicyJob>> {
  return parseShape(
    shape({ jobs: dict(policyJob) }),
    Bun.YAML.parse(
      readFileSync(
        join(findWorkspaceRoot(TOFU), '.github/workflows', name),
        'utf8'
      )
    ),
    name
  ).jobs;
}

test('CI applies policy independently of production and checks drift without applying', () => {
  const infra = workflow('deploy-infrastructure.yml');
  const apply = infra['infra-repository-policy'];
  const drift = workflow('verify-infrastructure-drift.yml')['infra-drift'];
  expect(infra['infra-production']?.needs).toBe('infra-fleet');
  for (const job of [apply, drift]) {
    expect(job?.environment).toBe('production');
    expect(job?.if).toContain("github.ref == 'refs/heads/main'");
  }
  expect(apply?.concurrency?.group).toBe('repository-policy');
  expect(drift?.concurrency?.group).toBeUndefined();
  expect(
    apply?.steps?.some((step) => step.run?.includes('#apply:repository-policy'))
  ).toBe(true);
  expect(
    drift?.steps?.some((step) => step.run?.includes('#drift:repository-policy'))
  ).toBe(true);
  expect(drift?.steps?.some((step) => step.run?.includes('#apply:'))).toBe(
    false
  );
  const checks = drift?.steps?.filter((step) => step.run?.includes('#drift:'));
  expect(checks).toHaveLength(5);
  for (const step of checks?.slice(1) ?? []) {
    expect(step.if).toBe(
      "${{ !cancelled() && steps.credentials.outcome == 'success' }}"
    );
  }
});

test('abandoned bootstrap lock recovery shares the policy lock and requires an explicit input', () => {
  const apply = workflow('deploy-infrastructure.yml')[
    'infra-repository-policy'
  ];
  expect(apply?.concurrency?.group).toBe('repository-policy');
  const steps = apply?.steps ?? [];
  const unlockAt = steps.findIndex(
    (step) =>
      step.run?.includes('#unlock:repository-policy') &&
      step.if === "${{ inputs.abandoned-bootstrap-lock != '' }}"
  );
  const applyAt = steps.findIndex((step) =>
    step.run?.includes('#apply:repository-policy')
  );
  expect(unlockAt).toBeGreaterThan(-1);
  expect(applyAt).toBeGreaterThan(unlockAt);
  const workflowSource = readFileSync(
    join(TOFU, '../../../../.github/workflows/deploy-infrastructure.yml'),
    'utf8'
  );
  expect(workflowSource).toContain(
    'TOFU_ABANDONED_LOCK_ID: ${{ inputs.abandoned-bootstrap-lock }}'
  );
});

test('abandoned foundation lock recovery is an explicit input before the foundation apply', () => {
  const steps =
    workflow('deploy-infrastructure.yml')['infra-production']?.steps ?? [];
  const unlockAt = steps.findIndex(
    (step) =>
      step.run?.includes('#unlock:foundation') &&
      step.if?.includes('abandoned-foundation-lock')
  );
  const applyAt = steps.findIndex((step) =>
    step.run?.includes('#apply:foundation')
  );
  expect(unlockAt).toBeGreaterThan(-1);
  expect(applyAt).toBeGreaterThan(unlockAt);
});

// regression: recovery-tag-protection-drift
test('release and recovery tags cannot be moved or deleted, and fixed labels are declared one file each', () => {
  expect(repository).toMatch(
    /resource "github_repository_ruleset" "release_tags" \{[\s\S]*?target\s*=\s*"tag"[\s\S]*?include\s*=\s*\["refs\/tags\/release-\*"\][\s\S]*?deletion\s*=\s*true[\s\S]*?update\s*=\s*true/
  );
  expect(repository).toMatch(
    /resource "github_repository_ruleset" "archive" \{[\s\S]*?target\s*=\s*"tag"[\s\S]*?include\s*=\s*\["refs\/tags\/recovery\/\*"\][\s\S]*?deletion\s*=\s*true[\s\S]*?update\s*=\s*true/
  );
  const directory = join(TOFU, 'modules/repository/labels');
  const label = shape({ name: text, color: text, description: text });
  const labels = readdirSync(directory).map((file) =>
    parseShape(
      label,
      JSON.parse(readFileSync(join(directory, file), 'utf8')),
      file
    )
  );
  for (const name of [
    'ci-failure',
    'security-alert',
    'planetscale-insight',
    'hotfix',
    'do-not-merge',
    'stale',
  ])
    expect(labels.map((label) => label.name)).toContain(name);
  for (const label of labels) expect(label.color).toMatch(/^[0-9a-f]{6}$/);
  expect(labels.some((label) => /^overnight:\d/.test(label.name))).toBe(false);
  expect(repository).not.toMatch(/resource "github_issue_labels"/);
});

test('the labels of exploratory testing are one taxonomy that OpenTofu creates and adopts', () => {
  const taxonomy = parseShape(
    list(shape({ name: text, color: text, description: text })),
    JSON.parse(
      readFileSync(
        join(
          TOFU,
          'modules/repository/label-taxonomies/exploratory-testing.json'
        ),
        'utf8'
      )
    ),
    'exploratory-testing.json'
  );
  const names = taxonomy.map((label) => label.name);
  expect(names).toContain('source:exploratory-testing');
  expect(new Set(names).size).toBe(names.length);
  for (const label of taxonomy) {
    expect(label.color).toMatch(/^[0-9a-f]{6}$/);
    expect(label.description.length).toBeLessThanOrEqual(100);
  }
  const directory = join(TOFU, 'modules/repository/labels');
  const single = readdirSync(directory).map(
    (file) =>
      parseShape(
        shape({ name: text }),
        JSON.parse(readFileSync(join(directory, file), 'utf8')),
        file
      ).name
  );
  expect(single.filter((name) => names.includes(name))).toEqual([]);
  for (const source of [repository, imports])
    expect(source).toContain('label-taxonomies/exploratory-testing.json');
});

test('bootstrap creates a declared label GitHub does not have yet', () => {
  const expectedTarget = parseExpression(
    'module.repository.github_issue_label.this[each.value]'
  );
  const adoption = parseConfig(imports).blocks.find(
    (block) =>
      block.type === 'import' &&
      Bun.deepEquals(block.body.attributes.get('to'), expectedTarget)
  );
  const selection = adoption?.body.attributes.get('for_each');
  const id = adoption?.body.attributes.get('id');
  if (selection === undefined || id === undefined) {
    throw new Error('Missing issue label import');
  }
  const present = 'bug';
  const absent = 'hotfix';
  const env = {
    files: sourceFiles(new Map()),
    names: {
      data: {
        github_issue_labels: {
          existing: {
            labels: [{ name: present }, { name: 'not-declared' }],
          },
        },
      },
      each: { value: present },
      local: {
        declared_label_names: [present, absent],
        labels_created_by_tofu: [absent],
      },
      var: { github: { repo: 'example' } },
    },
  };
  expect(evaluate(selection, env)).toEqual([present]);
  expect(evaluate(id, env)).toBe(`example:${present}`);
  const label = readFileSync(
    join(TOFU, 'modules/repository/labels/hotfix.json'),
    'utf8'
  );
  expect(JSON.parse(label)).toHaveProperty('name', absent);
});

// regression: repository-ruleset-main-outside-state
test('the main ruleset that already exists on GitHub is adopted, never created a second time', () => {
  expect(imports).toMatch(
    /import \{\s*to\s*=\s*module\.repository\.github_repository_ruleset\.main\s*id\s*=\s*"\$\{var\.github\.repo\}:\d+"\s*\}/
  );
});

// regression: git-cleanup-closed-unmerged
// regression: health-cleanup-diff-temporarily-unavailable
// regression: health-cleanup-oversized-comparison
// regression: health-cleanup-unrelated-history
// regression: health-cleanup-terminated-comparison
test('only GitHub removes merged heads, with no automated deletion of other branches', () => {
  const dir = join(findWorkspaceRoot(TOFU), '.github/workflows');
  expect(repository).toMatch(/delete_branch_on_merge\s*=\s*true/);
  for (const file of readdirSync(dir)) {
    const source = readFileSync(join(dir, file), 'utf8');
    expect(source, file).not.toMatch(
      /git push[^\n]*--delete|deleteRef\(|git\/refs\/heads[^\n]*--method DELETE|branch-maintenance\.ts/
    );
  }
});
