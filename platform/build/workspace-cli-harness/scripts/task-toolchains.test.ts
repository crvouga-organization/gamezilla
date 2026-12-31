import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  executionToolchainsFor,
  TASK_TOOLCHAINS,
  toolchainsFor,
} from './task-toolchains';
import { workflow } from './verify-workflow-fixture';

const ROOT = join(import.meta.dirname, '../../../..');

test('a task that needs a pinned toolchain is paired with it, and nothing else is', () => {
  expect(toolchainsFor(['@product/x#test'])).toEqual([]);
  expect(
    toolchainsFor(['@platform/db-schema-harness#test']).map((e) => e.directory)
  ).toEqual(['platform/db/db-schema-harness']);
  expect(
    toolchainsFor(['@platform/room-formal-harness#test']).map(
      (e) => e.directory
    )
  ).toEqual(['platform/room/room-formal-harness']);
  expect(
    toolchainsFor(['@platform/room-formal-harness#formal-nightly']).map(
      (e) => e.tools
    )
  ).toEqual([['http:apalache', 'java']]);
});

test.each([
  '@platform/db-indexes-formal-harness',
  '@platform/db-schema-harness',
  '@platform/room-formal-harness',
  '@product/game-session-formal-harness',
  '@platform/matchmaking-formal-harness',
  '@platform/outbox-formal-harness',
])('the models of %s get the model checker in Contracts', (name) => {
  const taskId = `${name}#test:contract`;
  expect(toolchainsFor([taskId]).map((entry) => entry.tools)).toEqual([
    ['http:apalache', 'java'],
  ]);
  const setup = workflow('verify-contracts.yml').jobs['contracts']?.steps?.find(
    (step) => step.uses === './.github/actions/setup'
  );
  expect(setup?.with?.['tools']?.split(' ')).toEqual(
    expect.arrayContaining(['http:apalache', 'java'])
  );
});

test('every toolchain directory pins its tools', () => {
  for (const entry of TASK_TOOLCHAINS)
    expect(existsSync(join(ROOT, entry.directory, 'mise.toml'))).toBe(true);
});

test.each([
  ['@product/experience-coverage-harness#test', ['http:chrome-for-testing']],
  [
    '@platform/sync-engine-harness#test',
    ['http:lean', 'http:apalache', 'java'],
  ],
  ['@platform/sync-engine-harness#formal-nightly', ['http:apalache', 'java']],
  ['@platform/quint-server#test', ['http:apalache', 'java']],
  ['//#task:verify:coverage', ['http:lean', 'http:apalache', 'java']],
])('%s installs its required tools from the root pins', (taskId, tools) => {
  expect(toolchainsFor([taskId])).toEqual([{ taskId, directory: '.', tools }]);
});

test('the Alloy launcher unit test uses fake Java paths', () => {
  expect(toolchainsFor(['@platform/alloy-server#test'])).toEqual([]);
});

test('infra tests install root tools during execution', () => {
  const taskId = '@product/infra-server#test';
  expect(toolchainsFor([taskId])).toEqual([]);
  expect(executionToolchainsFor(['@product/infra-report-shared#test'])).toEqual(
    []
  );
  expect(executionToolchainsFor([taskId])).toEqual([
    { taskId, directory: '.', tools: ['opentofu', 'conftest'] },
  ]);
});
