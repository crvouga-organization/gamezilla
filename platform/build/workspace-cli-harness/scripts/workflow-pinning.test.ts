import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@platform/assert-shared/present';
import {
  isJsonRecord,
  jsonField,
  jsonRecordField,
  jsonString,
} from './json-fields';
import { type Fixture, isFixtureRecord, readYamlFixture } from './yaml-fixture';

const ROOT = join(import.meta.dirname, '../../../..');

function workflowYamlNames(): string[] {
  return readdirSync(join(ROOT, '.github/workflows')).filter((file) =>
    /\.ya?ml$/.test(file)
  );
}

function workflowFiles(): string[] {
  const files = workflowYamlNames().map((file) =>
    join(ROOT, '.github/workflows', file)
  );
  const actions = join(ROOT, '.github/actions');
  for (const entry of readdirSync(actions, { recursive: true }))
    if (/(^|\/)action\.ya?ml$/.test(String(entry).replaceAll('\\', '/')))
      files.push(join(actions, String(entry)));
  return files;
}

test('every action from outside this repository is pinned to a commit SHA', () => {
  const unpinned: string[] = [];
  let external = 0;
  for (const file of workflowFiles())
    for (const match of readFileSync(file, 'utf8').matchAll(
      /^\s*(?:-\s*)?uses:\s*(\S+)(.*)$/gm
    )) {
      const ref = present(match[1], 'match[1]');
      if (ref.startsWith('./')) continue;
      external += 1;
      if (!/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/.test(ref))
        unpinned.push(`${file}: ${ref}`);
      else if (!/^\s+# v\d+(\.\d+)*$/.test(match[2] ?? ''))
        unpinned.push(`${file}: ${ref} needs a "# vX.Y.Z" comment`);
    }
  expect(external).toBeGreaterThan(0);
  expect(unpinned).toEqual([]);
});

type Step = Fixture & { run?: unknown; with?: unknown };

function isStepList(value: unknown): value is Step[] {
  return Array.isArray(value) && value.every(isFixtureRecord);
}

function stepsIn(owner: unknown): Step[] {
  const steps = jsonField(owner, 'steps');
  return isStepList(steps) ? steps : [];
}

function steps(file: string): Step[] {
  const parsed = readYamlFixture(file);
  const jobs = jsonRecordField(parsed, 'jobs') ?? {};
  return [
    ...Object.values(jobs).flatMap(stepsIn),
    ...stepsIn(jsonField(parsed, 'runs')),
  ];
}

function keysOf(value: unknown): string[] {
  return isJsonRecord(value) ? Object.keys(value) : [];
}

test('no workflow has a privileged trigger a fork can start', () => {
  const privileged = [
    'pull_request_target',
    'issue_comment',
    'pull_request_review',
    'pull_request_review_comment',
  ];
  for (const file of workflowYamlNames()) {
    const workflow = readYamlFixture(join(ROOT, '.github/workflows', file));
    if (keysOf(jsonField(workflow, 'on')).includes('workflow_run')) {
      expect(
        jsonField(
          jsonRecordField(jsonField(workflow, 'on'), 'workflow_run'),
          'branches'
        )
      ).toEqual(['main']);
      for (const job of Object.values(
        jsonRecordField(workflow, 'jobs') ?? {}
      ).filter((job) => !jsonField(job, 'needs'))) {
        const condition = jsonString(jsonField(job, 'if')) ?? '';
        expect(condition).toContain(
          'github.event.workflow_run.head_repository.full_name == github.repository'
        );
        expectTrustedSource(workflow, file, condition);
      }
    }
    for (const trigger of privileged)
      expect(keysOf(jsonField(workflow, 'on')), file).not.toContain(trigger);
  }
});

test('no checkout persists the job token', () => {
  const persisting: string[] = [];
  for (const file of workflowFiles())
    for (const step of steps(file))
      if (
        jsonString(step['uses'])?.startsWith('actions/checkout@') &&
        jsonRecordField(step, 'with')?.['persist-credentials'] !== false
      )
        persisting.push(file);
  expect(persisting).toEqual([]);
});

// regression: pr-hygiene-conflict-human-hold
test('automated workflows leave merge-hold labels to the PR owner and maintainer', () => {
  for (const file of workflowFiles())
    for (const step of steps(file)) {
      const run = jsonString(step['run']);
      if (run !== undefined)
        expect(run).not.toMatch(
          /--(?:add|remove)-label\s+['"]?(?:needs-human|do-not-merge)/
        );
    }
});

test('a push starts independent source checks on main with no PR or merge queue', () => {
  for (const file of workflowYamlNames()) {
    const workflow = readYamlFixture(join(ROOT, '.github/workflows', file));
    const on = jsonField(workflow, 'on');
    expect(keysOf(on), file).not.toContain('merge_group');
    expect(keysOf(on), file).not.toContain('pull_request');
    if (!keysOf(on).includes('push')) continue;
    if (file.startsWith('verify-')) {
      expect(jsonField(on, 'push')).toEqual({ branches: ['main'] });
      expect(keysOf(on).sort()).toEqual(['push', 'workflow_dispatch']);
      expect(jsonField(workflow, 'permissions')).not.toHaveProperty(
        'contents',
        'write'
      );
      continue;
    }
    if (file === 'deploy-web.yml') continue;
    expect([
      'deploy-infrastructure.yml',
      'deploy-mobile.yml',
      'deploy-mobile-ota.yml',
    ]).toContain(file);
    const paths = jsonField(jsonField(on, 'push'), 'paths');
    expect(Array.isArray(paths) && paths.length > 0, file).toBe(true);
  }
});

test('every workflow names one responsibility and has a matching file and run title', () => {
  const files = workflowYamlNames();
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const workflow = readYamlFixture(join(ROOT, '.github/workflows', file));
    const name = jsonString(jsonField(workflow, 'name')) ?? '';
    expect(name, file).toMatch(
      /^(Deploy|Verify|Repair|Ops) [A-Z][A-Za-z0-9]*(?: (?:and|of|for|[A-Z][A-Za-z0-9]*))*$/
    );
    expect(file).toBe(name.toLowerCase().replaceAll(' ', '-') + '.yml');
    const title = jsonString(jsonField(workflow, 'run-name'));
    if (title !== undefined)
      expect(title === name || title.startsWith(name + ' · '), file).toBe(true);
  }
});

function expectTrustedSource(
  workflow: unknown,
  file: string,
  condition: string
) {
  const upstream = jsonField(
    jsonField(jsonField(workflow, 'on'), 'workflow_run'),
    'workflows'
  );
  if (!Array.isArray(upstream) || !upstream.length)
    throw new Error('Expected explicit sources for ' + file);
  for (const source of upstream) {
    const path = String(source).toLowerCase().replaceAll(' ', '-') + '.yml';
    expect(workflowYamlNames()).toContain(path);
    expect(condition, file).toContain(
      `github.event.workflow_run.path == '.github/workflows/${path}'`
    );
  }
}

test('verification records evidence without writing issues or source', () => {
  for (const file of workflowYamlNames().filter((name) =>
    name.startsWith('verify-')
  )) {
    const workflow = readYamlFixture(join(ROOT, '.github/workflows', file));
    for (const scope of [
      workflow,
      ...Object.values(jsonRecordField(workflow, 'jobs') ?? {}),
    ]) {
      const permissions = jsonField(scope, 'permissions');
      expect(permissions, file).not.toBe('write-all');
      for (const key of ['issues', 'pull-requests', 'contents', 'deployments'])
        expect(jsonField(permissions, key), file).not.toBe('write');
    }
  }
});
