import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  commandName,
  EXAMPLE_SETUP,
  exampleId,
} from '@product/test-world-harness/feature-targets';
import { REPOSITORY } from '@product/scenario-catalog-harness/catalog-files';
import { present } from '@platform/assert-shared/present';
import type { Scenario } from '@platform/deterministic-scenario-shared/scenario';
import { featureExamples } from '@platform/gherkin-server/bun-test';
import { playReplays } from '../src/play-replays';
import { withScratchFolder } from '../src/scratch-folder';

const featureUri = 'product/app-shell/specs/app-shell.feature';
const { ctx, steps } = present(
  featureExamples(readFileSync(join(REPOSITORY, featureUri), 'utf8'), {
    packageName: '@product/app-shell-harness',
    featureUri,
  })[0],
  'an application feature'
);

const scenario: Scenario = {
  target: exampleId(ctx, steps),
  ...EXAMPLE_SETUP,
  steps: steps.map((step, index) => ({
    action: commandName(step, index),
    args: [],
  })),
};

const requests = [
  { key: 'recorded', fidelity: null, replay: scenario },
  { key: 'live', fidelity: 'localhost', replay: scenario },
  { key: 'partial', fidelity: null, replay: { ...scenario, steps: [] } },
  { key: 'seed', fidelity: null, replay: { ...scenario, seed: 42 } },
  {
    key: 'input',
    fidelity: null,
    replay: { ...scenario, input: { name: 'untrusted' } },
  },
  {
    key: 'order',
    fidelity: null,
    replay: { ...scenario, steps: scenario.steps.toReversed() },
  },
  {
    key: 'forged',
    fidelity: null,
    replay: {
      ...scenario,
      steps: scenario.steps.map((step) => ({
        ...step,
        args: ['injected'],
      })),
    },
  },
  {
    key: 'wrong owner',
    fidelity: null,
    replay: {
      ...scenario,
      target: scenario.target.replace(
        'runtime-harness-ts',
        '../runtime-harness-ts'
      ),
    },
  },
] as const;

test('the isolated player resolves only commands from the registered feature and host', async () => {
  const results = await withScratchFolder((folder) =>
    playReplays(requests, folder)
  );
  expect(
    Object.fromEntries(results.map(({ key, verdict }) => [key, verdict]))
  ).toEqual({
    recorded: 'passes',
    live: 'unsupported',
    partial: 'incompatible',
    seed: 'incompatible',
    input: 'incompatible',
    order: 'incompatible',
    forged: 'incompatible',
    'wrong owner': 'incompatible',
  });
  const original = present(
    results.find(({ key }) => key === 'recorded')?.outcome,
    'the trusted application run'
  );
  expect(original.commands.applied).toBe(steps.length);
  const [second] = await withScratchFolder((folder) =>
    playReplays(
      [{ key: 'again', fidelity: null, replay: original.scenario }],
      folder
    )
  );
  expect(second?.verdict).toBe('passes');
  expect(second?.outcome).toEqual(original);
}, 120_000);
