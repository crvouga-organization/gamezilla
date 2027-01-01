import { expect, test } from 'bun:test';
import { instructions } from '@platform/factory-adapter-agent-shared/agent';
import { allowed, factoryConfig, repairConfig } from '../config';

test('the factory edits product code and never its own rules, tooling, infrastructure or secrets', () => {
  for (const path of [
    'product/play/example/src/a.ts',
    'apps/client/src/a.tsx',
    'platform/ui/ui-shared/src/a.css',
    'docs/EXAMPLE.md',
  ])
    expect({ path, allowed: allowed(path) }).toEqual({ path, allowed: true });
  for (const path of [
    'apps/stack/scripts/release.ts',
    'platform/std/assert-shared/src/singleton.ts',
    'platform/factory/factory-shared/src/edit-policy.ts',
    'platform/build/workspace-cli-harness/scripts/factory/config.ts',
    'platform/secrets/secret-store-shared/src/a.ts',
    'product/infrastructure/infra-server/src/a.ts',
    'product/developer-tools/release-gate-harness/scripts/a.ts',
    '.github/workflows/ops-agent-assignment.yml',
    'product/../.github/a.ts',
    'product/play/.hidden/a.ts',
    'product/play/example/package.json',
    'bun.lock',
  ])
    expect({ path, allowed: allowed(path) }).toEqual({ path, allowed: false });
});

test('the worker is told the same reach the edit policy enforces', () => {
  expect(factoryConfig.agent.readable('mise-tasks/verify-source')).toBeTrue();
  expect(allowed('mise-tasks/verify-source')).toBeFalse();
  const text = instructions({ ...factoryConfig.agent, allow: allowed });
  expect(text).toContain('Follow AGENTS.md.');
  expect(text).toContain(
    'nothing in infrastructure, developer-tools, platform/build, platform/factory or secrets'
  );
  expect(text).toContain('{"run":"bun agent check --tests --path');
  expect(
    factoryConfig.agent.readable('.github/workflows/ops-agent-assignment.yml')
  ).toBeTrue();
  expect(
    factoryConfig.agent.readable('product/infrastructure/a.openslo.yaml')
  ).toBe(true);
});

test('formatting does not require verification', () => {
  const { sandbox } = factoryConfig;
  expect(sandbox.format(['docs/A.md'])).toBeUndefined();
  expect(sandbox.format(['product/a/src/a.ts', 'docs/A.md'])).toBe(
    "node_modules/.bin/biome check --write 'product/a/src/a.ts'"
  );
});

test('only explicit maintainer dispatch may repair the named CI issue', () => {
  const dispatch = {
    GITHUB_REF: 'refs/heads/main',
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_ACTOR: 'maintainer',
    GITHUB_TRIGGERING_ACTOR: 'maintainer',
    CI_REPAIR_MAINTAINERS: 'owner, maintainer',
    ISSUE: '12',
    CI_REPAIR_ISSUE: '12',
  };
  const script =
    'platform/build/workspace-cli-harness/scripts/verify-naming.ts';
  expect(repairConfig({}).allow(script)).toBeFalse();
  const approved = repairConfig(dispatch);
  expect(approved.allow(script)).toBeTrue();
  expect(approved.allow(script.replace('naming', 'secrets'))).toBeFalse();
  expect(approved.allow('product/a/src/code.ts')).toBeFalse();
  expect(approved.allow('.github/workflows/verify.yml')).toBeFalse();
  for (const changes of [
    { GITHUB_EVENT_NAME: 'schedule' },
    { GITHUB_ACTOR: 'other' },
    { GITHUB_TRIGGERING_ACTOR: 'other' },
    { ISSUE: '13' },
    { CI_REPAIR_MAINTAINERS: '' },
  ]) {
    expect(() => repairConfig({ ...dispatch, ...changes })).toThrow();
  }
});

test('repair credentials are checked before the first lease', async () => {
  const workflow = await Bun.file(
    new URL(
      '../../../../../../.github/workflows/ops-agent-assignment.yml',
      import.meta.url
    )
  ).text();
  const guard = workflow.indexOf('secrets.INFERENCE_TOKEN');
  expect(guard).toBeGreaterThan(0);
  expect(guard).toBeLessThan(workflow.indexOf('id: assign'));
  expect(workflow).toContain('secrets.FACTORY_GITHUB_TOKEN');
  expect(workflow).toContain('INFERENCE_TOKEN: ${{ secrets.INFERENCE_TOKEN }}');
  expect(workflow).toContain('needs: [assign, propose]');
  expect(workflow.match(/environment: factory/g)).toHaveLength(3);
});

test('TypeScript proposals require package typechecks and their actual regression files', () => {
  const validate = factoryConfig.sandbox.validate;
  expect(validate?.(['docs/A.md'])).toBeUndefined();
  expect(validate?.(['product/a/src/a.ts'])).toContain('exit 1');
  const script = validate?.([
    'product/a/src/a.ts',
    'product/a/tests/a.test.ts',
  ]);
  expect(script).toContain('bun run tc && bun run --if-present test');
  expect(script).toContain("bun test './product/a/tests/a.test.ts'");
});
