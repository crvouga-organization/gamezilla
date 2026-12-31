import { expect, test } from 'bun:test';
import { instructions } from '@platform/factory-adapter-agent-shared/agent';
import { allowed, factoryConfig } from '../config';

test('the factory edits product code and never its own rules, tooling, infrastructure or secrets', () => {
  for (const path of [
    'product/play/example/src/a.ts',
    'apps/client/src/a.tsx',
    'platform/ui/ui-shared/src/a.css',
    'docs/EXAMPLE.md',
  ])
    expect({ path, allowed: allowed(path) }).toEqual({ path, allowed: true });
  for (const path of [
    'platform/factory/factory-shared/src/edit-policy.ts',
    'platform/build/workspace-cli-harness/scripts/factory/config.ts',
    'platform/secrets/secret-store-shared/src/a.ts',
    'product/infrastructure/infra-server/src/a.ts',
    'product/developer-tools/release-gate-harness/scripts/a.ts',
    '.github/workflows/factory.yml',
    'product/../.github/a.ts',
    'product/play/.hidden/a.ts',
    'product/play/example/package.json',
    'bun.lock',
  ])
    expect({ path, allowed: allowed(path) }).toEqual({ path, allowed: false });
});

test('the worker is told the same reach the edit policy enforces', () => {
  const text = instructions({ ...factoryConfig.agent, allow: allowed });
  expect(text).toContain('Follow AGENTS.md.');
  expect(text).toContain(
    'nothing in infrastructure, developer-tools, platform/build, platform/factory or secrets'
  );
  expect(text).toContain('{"run":"bun agent check --tests --path');
  expect(factoryConfig.agent.readable('.github/workflows/factory.yml')).toBe(
    false
  );
  expect(
    factoryConfig.agent.readable('product/infrastructure/a.openslo.yaml')
  ).toBe(true);
});

test('checks run for the whole change and again for each changed test', () => {
  const { sandbox } = factoryConfig;
  expect(
    sandbox.checks(['product/a/src/a.ts', 'product/a/tests/a.test.ts'])
  ).toEqual([
    'bun agent check',
    "bun agent check --tests --path 'product/a/tests/a.test.ts'",
  ]);
  expect(sandbox.format(['docs/A.md'])).toBeUndefined();
  expect(sandbox.format(['product/a/src/a.ts', 'docs/A.md'])).toBe(
    "node_modules/.bin/biome check --write 'product/a/src/a.ts'"
  );
});

test('every pipeline the schedule names has a workflow', () => {
  const { schedule, github } = factoryConfig;
  const named = [
    schedule.pipeline,
    ...schedule.periodic.flatMap(({ pipeline, recovery }) =>
      recovery === undefined ? [pipeline] : [pipeline, recovery.after]
    ),
  ];
  expect(named.filter((name) => github.workflows[name] === undefined)).toEqual(
    []
  );
  expect(github.labels.blocked).toContain(github.labels.paused);
});
