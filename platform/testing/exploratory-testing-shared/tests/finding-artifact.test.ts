import { describe, expect, test } from 'bun:test';
import {
  readReplay,
  replayScenario,
} from '@platform/deterministic-scenario-shared/replay';
import { findDefect } from '@platform/exploratory-testing-shared/find-defect';
import { findingArtifact } from '@platform/exploratory-testing-shared/finding-artifact';
import { sanitize } from '@platform/exploratory-testing-shared/sanitize';
import { tallyTarget } from './shared-tally-target';

const PROVENANCE = {
  sha: 'a'.repeat(40),
  at: '2026-12-22T00:00:00.000Z',
  campaign: 'test',
  runtime: 'bun',
  synthetic: true,
} as const;
const TOKEN = `ghp_${'x'.repeat(30)}`;

test('an artifact alone is enough to replay the finding', async () => {
  const target = tallyTarget('wrong-sum');
  const { finding } = await findDefect(target, 'tally.adds-up');
  const artifact = findingArtifact(finding, PROVENANCE);
  const { scenario, fingerprint } = readReplay(
    JSON.parse(JSON.stringify(artifact))
  );
  const { failure } = await replayScenario(target, scenario, null);
  expect(failure?.fingerprint).toBe(fingerprint ?? '');
  expect(artifact.report).toMatchObject({
    provenance: { sha: PROVENANCE.sha, synthetic: true },
    target: target.id,
    expected: 'The total is the sum of every tap.',
    actual: 'the total does not add up',
    confirmation: { attempts: 2, reproduced: 2 },
  });
  expect(artifact.history).toHaveLength(1);
});

test('a scenario that holds a credential is never published', async () => {
  const target = tallyTarget('wrong-sum');
  const { finding } = await findDefect(target, 'tally.adds-up');
  const leaking = {
    ...finding,
    minimized: {
      ...finding.minimized,
      scenario: { ...finding.minimized.scenario, input: TOKEN },
    },
  };
  expect(() => findingArtifact(leaking, PROVENANCE)).toThrow('credential');
});

describe('published text', () => {
  test.each([
    [`token ${TOKEN}`, 'token [redacted]'],
    [
      'Authorization: Bearer abcdefghijklmnopqrstuvwx',
      'Authorization: [redacted]',
    ],
    ['postgres://user:secret@db.internal/app', '[redacted]db.internal/app'],
    ['/home/somebody/repo/a.ts', '~/repo/a.ts'],
    ['from someone@company.io', 'from [email]'],
    ['from ann@example.com', 'from ann@example.com'],
    ['a phone shows an old total', 'a phone shows an old total'],
  ])('%s', (text, safe) => {
    expect(sanitize(text)).toBe(safe);
  });
});
