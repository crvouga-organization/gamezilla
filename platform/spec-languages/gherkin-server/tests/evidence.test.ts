import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  evidenceDir,
  readEvidence,
} from '@platform/conformance-server/evidence-store';
import { sha256 } from '@platform/conformance-shared/evidence';
import { removeTree } from '@platform/fs-server/remove-tree';
import { runFeature } from '@platform/gherkin-server/bun-test';
import { recordScenario } from '@platform/gherkin-server/evidence';
import { hostLimit } from '@platform/gherkin-shared/failure';
import { observeCase } from '@platform/gherkin-shared/observed-cases';
import { setWorld, stepsFor } from '@platform/gherkin-shared/registry';

const reportDir = mkdtempSync(join(tmpdir(), 'gherkin-evidence-'));
afterAll(() => removeTree(reportDir, { whenLocked: 'leave' }));

const { Then } = stepsFor<object>();
setWorld<object>({ create: async () => ({}), dispose: async () => {} });
Then('the evidence world holds', (w) => observeCase(w, 'current-route'));
Then('the evidence world cannot run here', (w) => {
  observeCase(w, 'partial-route');
  throw hostLimit('this host cannot do that');
});

const feature = `Feature: Evidence
  Scenario: A scenario that passes
    Then the evidence world holds

  Scenario: A scenario the host cannot finish
    Then the evidence world cannot run here
`;

runFeature(
  feature,
  {
    packageName: '@platform/gherkin',
    featureUri: 'specs/gherkin/evidence.feature',
    reportDir,
    layer: 'release',
  },
  (name, run) => {
    test(name, async () => {
      if (name === 'A scenario the host cannot finish') {
        await expect(run()).rejects.toThrow(
          'host limit: this host cannot do that'
        );
      } else {
        await run();
      }
    });
  }
);

const limited = {
  id: 'scenario:A scenario the host cannot finish',
  layer: 'release',
  status: 'fail',
  detail: 'host limit: this host cannot do that',
} as const;

// regression: report-host-limit-evidence
test('successful and interrupted scenarios have distinct recorded verdicts', () => {
  const { records, malformed } = readEvidence(reportDir);
  expect(malformed).toEqual([]);
  expect(records).toEqual([
    {
      specUri: 'specs/gherkin/evidence.feature',
      kind: 'behavior',
      specSha256: sha256(feature),
      packageName: '@platform/gherkin',
      obligations: [
        {
          id: 'scenario:A scenario that passes',
          layer: 'release',
          status: 'pass',
          cases: ['current-route'],
        },
        limited,
      ],
    },
  ]);
});

test('a failed scenario is recorded as failing, beside the others', () => {
  recordScenario({
    reportDir,
    packageName: '@platform/gherkin',
    featureUri: 'specs/gherkin/evidence.feature',
    featureSource: feature,
    layer: 'release',
    scenarioName: 'A scenario that fails',
    status: 'fail',
    detail: 'expected 1 to be 2',
  });
  const [record] = readEvidence(reportDir).records;
  expect(record?.obligations).toEqual([
    {
      id: 'scenario:A scenario that fails',
      layer: 'release',
      status: 'fail',
      detail: 'expected 1 to be 2',
    },
    {
      id: 'scenario:A scenario that passes',
      layer: 'release',
      status: 'pass',
      cases: ['current-route'],
    },
    limited,
  ]);
});

test('corrupted evidence JSON is reported as malformed instead of throwing', () => {
  const brokenDir = mkdtempSync(join(tmpdir(), 'gherkin-malformed-'));
  try {
    const dir = evidenceDir(brokenDir);
    recordScenario({
      reportDir: brokenDir,
      packageName: '@platform/gherkin',
      featureUri: 'specs/gherkin/evidence.feature',
      featureSource: feature,
      layer: 'release',
      scenarioName: 'A scenario that passes',
      status: 'pass',
    });
    const brokenFile = join(dir, 'truncated.json');
    writeFileSync(brokenFile, '{"specUri":');
    const result = readEvidence(brokenDir);
    expect(result.malformed).toEqual([brokenFile]);
    expect(result.records).toHaveLength(1);
  } finally {
    removeTree(brokenDir, { whenLocked: 'leave' });
  }
});
