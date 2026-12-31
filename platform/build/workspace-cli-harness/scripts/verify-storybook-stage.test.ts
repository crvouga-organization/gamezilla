import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import { jsonField, jsonRecordField, jsonString } from './json-fields';
import {
  STORYBOOK_GENERAL_PARTS,
  STORYBOOK_JOURNEY_PARTS,
  STORYBOOK_PARTS,
  STORYBOOK_TASKS,
} from './turbo-ci-catalog';

const OWNER = '@product/storybook-harness';
const UI_HARNESS = new URL(
  '../../../../product/developer-tools/storybook-harness/',
  import.meta.url
);
const JOURNEYS = "'storybook integration: quoridor overhaul (classic|hill) '";

function readHarnessJson(file: string): unknown {
  return JSON.parse(readFileSync(new URL(file, UI_HARNESS), 'utf8'));
}

// regression: uncached-storybook-coverage-prerequisite
// regression: cached-storybook-consumer-false-timeout
test('only the first Storybook part runs the coverage prerequisite', () => {
  const tasks = jsonRecordField(readHarnessJson('turbo.json'), 'tasks');
  const parts = Array.from(
    { length: STORYBOOK_PARTS },
    (_, index) => 'ci:storybook:' + String(index)
  );
  expect(STORYBOOK_TASKS).toEqual(parts.map((part) => OWNER + '#' + part));
  for (const [index, part] of parts.entries()) {
    const dependencies = jsonField(jsonRecordField(tasks, part), 'dependsOn');
    expect(dependencies).toEqual(
      index === 0
        ? ['storybook:build', 'storybook:coverage']
        : ['storybook:build']
    );
  }
});

function expectPartScript(script: string, part: number): void {
  if (part < STORYBOOK_GENERAL_PARTS) {
    expect(script).toContain(`--grep-invert ${JOURNEYS}`);
    expect(script).toContain(
      `--shard=${String(part + 1)}/${String(STORYBOOK_GENERAL_PARTS)}`
    );
    return;
  }
  expect(script).toContain(`--grep ${JOURNEYS}`);
  expect(script).toContain(
    `--shard=${String(part - STORYBOOK_GENERAL_PARTS + 1)}/${String(STORYBOOK_JOURNEY_PARTS)}`
  );
}

// regression: storybook-part-exceeds-release-task-budget
test('every Storybook part is a script and a task that runs its own shard', () => {
  const scripts =
    jsonRecordField(readHarnessJson('package.json'), 'scripts') ?? {};
  const tasks = jsonRecordField(readHarnessJson('turbo.json'), 'tasks') ?? {};
  const parts = Object.keys(scripts).filter((name) =>
    name.startsWith('ci:storybook:')
  );
  expect(parts).toHaveLength(STORYBOOK_PARTS);
  for (let part = 0; part < STORYBOOK_PARTS; part++) {
    const name = `ci:storybook:${String(part)}`;
    expectPartScript(jsonString(scripts[name]) ?? '', part);
    expect(tasks[name]).toBeDefined();
  }
});
