import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  FACTORY_MANAGER_TASK_TITLE,
  loadFactoryManagerConfig,
  parseGitHubRepo,
  renderFactoryManagerTask,
} from './factory-manager-task';

const CONFIG = join(import.meta.dirname, 'factory-manager.json');
const ROOT = join(import.meta.dirname, '..', '..', '..', '..');

test('rendered task fetches the config from its actual repo path', () => {
  const { intervalMs } = loadFactoryManagerConfig(CONFIG);
  const task = renderFactoryManagerTask({
    repo: 'example-org/example-repo',
    repoRoot: ROOT,
    configPath: CONFIG,
    intervalMs,
  });
  const rel =
    'platform/build/workspace-cli-harness/scripts/factory-manager.json';
  expect(task.title).toBe(FACTORY_MANAGER_TASK_TITLE);
  expect(task.enabled).toBe(true);
  expect(task.schedule).toEqual({ type: 'interval', everyMs: intervalMs });
  expect(task.prompt).toContain(`is ${rel} on REPO's default branch`);
  expect(task.prompt).toContain(
    `gh api 'repos/example-org/example-repo/contents/${rel}'`
  );
  expect(existsSync(join(ROOT, rel))).toBe(true);
  expect(task.prompt).not.toContain('libs/tools-harness-ts');
});

test('rendered prompt follows a moved config instead of a hardcoded path', () => {
  const task = renderFactoryManagerTask({
    repo: 'owner/name',
    repoRoot: '/repo',
    configPath: '/repo/somewhere/else/factory-manager.json',
    intervalMs: 300_000,
  });
  expect(task.prompt).toContain(`contents/somewhere/else/factory-manager.json`);
  expect(task.prompt).not.toContain('platform/build/workspace-cli-harness');
});

test('parses GitHub owner/name from HTTPS, SSH, and slug forms', () => {
  expect(parseGitHubRepo('owner/name')).toBe('owner/name');
  expect(parseGitHubRepo('https://github.com/owner/name.git\n')).toBe(
    'owner/name'
  );
  expect(parseGitHubRepo('git@github.com:owner/name.git')).toBe('owner/name');
  expect(() => parseGitHubRepo('https://example.invalid/repo')).toThrow(
    RangeError
  );
});

test('render rejects non-positive intervals and paths outside the repo', () => {
  expect(() =>
    renderFactoryManagerTask({
      repo: 'owner/name',
      repoRoot: '/repo',
      configPath: '/repo/factory-manager.json',
      intervalMs: 0,
    })
  ).toThrow(RangeError);
  expect(() =>
    renderFactoryManagerTask({
      repo: 'owner/name',
      repoRoot: '/repo',
      configPath: '/elsewhere/factory-manager.json',
      intervalMs: 300_000,
    })
  ).toThrow(RangeError);
});
