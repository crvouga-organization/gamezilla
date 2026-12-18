import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = join(import.meta.dirname, 'factory-manager.json');

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function hasManagerKeys(value: Record<string, unknown>): boolean {
  const keys = Object.keys(value);
  return (
    keys.length === 2 &&
    keys.includes('intervalMs') &&
    keys.includes('managerPrompt')
  );
}

function stringLines(value: unknown): readonly string[] | null {
  if (!Array.isArray(value) || !value.every(isString)) return null;
  return value;
}

function managerConfig(value: unknown): {
  readonly intervalMs: number;
  readonly managerPrompt: string;
} | null {
  if (!isRecord(value) || !hasManagerKeys(value)) return null;
  const intervalMs = value['intervalMs'];
  const lines = stringLines(value['managerPrompt']);
  if (typeof intervalMs !== 'number' || lines === null) return null;
  return { intervalMs, managerPrompt: lines.join('\n') };
}

test('checked-in factory manager config prefers Grok, then the personal Claude account', () => {
  const config = managerConfig(JSON.parse(readFileSync(FILE, 'utf8')));
  expect(config).not.toBeNull();
  if (config === null) return;
  expect(config.intervalMs).toBe(300_000);
  const { managerPrompt } = config;
  const grok = managerPrompt.indexOf(
    '1. instanceId `grok_2`, model `grok-4.7-build-fast`'
  );
  const personal = managerPrompt.indexOf(
    '2. instanceId `claude_bjvouga`, model `claude-sonnet-5-5`'
  );
  expect(grok).toBeGreaterThanOrEqual(0);
  expect(personal).toBeGreaterThan(grok);
  expect(managerPrompt).toContain(
    'Do not pass `claudeAgent`, `codex`, `antigravity`, or any other model.'
  );
  expect(managerPrompt).toContain(
    'If both candidates are disabled or usage-blocked, launch no workers this sweep.'
  );
  expect(managerPrompt).not.toContain('instanceId `claudeAgent`');
  expect(managerPrompt).not.toContain('instanceId `codex`');
  expect(managerPrompt).not.toContain('instanceId `antigravity`');
  expect(managerPrompt).toContain('Total fleet cap: 5 active `Factory ·`');
  expect(managerPrompt).toContain(
    'environmentId="7f0953b7-0e00-41b1-958f-b386a11f7d3a"'
  );
  expect(managerPrompt).toContain(
    'environmentId="18889737-a973-426f-8d79-c7111a48e6bb"'
  );
  expect(managerPrompt).toContain(
    'environmentId="c62419fd-a559-4ef1-83f7-6efb46d94f4b"'
  );
  expect(managerPrompt.endsWith('on this manager thread and stop.')).toBe(true);
  expect(managerPrompt).toContain(
    'gh repo view --json nameWithOwner --jq .nameWithOwner'
  );
  expect(managerPrompt).toContain('--repo "$REPO"');
});
