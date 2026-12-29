import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { field, texts } from '@platform/matchmaking-formal-harness/formal-json';
import { TLA_DIR } from '@platform/matchmaking-formal-harness/paths';
import { checks, manifestJson, runModelChecks } from './model-checks';

const SAFETY = [
  'TypeOK',
  'NoTwoGames',
  'NoSearchTwice',
  'LeftNeverMatched',
  'MatchAtomic',
  'MatchesCompatible',
  'AvailabilityTracksGames',
  'FormationNeverThrows',
  'ListedWhileWaiting',
];

const GUARDED = [
  'NoTwoGames',
  'LeftNeverMatched',
  'MatchAtomic',
  'MatchesCompatible',
  'AvailabilityTracksGames',
  'FormationNeverThrows',
  'ListedWhileWaiting',
  'CompatibleEventuallyMatched',
];

function expectCoverage(): void {
  const passing = new Set(
    checks
      .filter((check) => check.expectation === 'pass')
      .flatMap((check) => check.properties)
  );
  for (const name of [...SAFETY, 'CompatibleEventuallyMatched']) {
    expect(passing.has(name), `${name} has no passing check`).toBe(true);
  }
  const violated = new Set(checks.map((check) => check.violates));
  for (const name of GUARDED) {
    expect(violated.has(name), `${name} has no mutant`).toBe(true);
  }
  const mutants = field(manifestJson, 'mutants');
  const described =
    typeof mutants === 'object' && mutants !== null
      ? Object.keys(mutants).sort()
      : [];
  expect(described).toEqual(
    checks
      .filter((check) => check.kind === 'mutant')
      .map((check) => check.config)
      .sort()
  );
  for (const check of checks) {
    expect(check.kind === 'mutant', check.id).toBe(
      check.expectation === 'violation'
    );
  }
  expect(texts(field(manifestJson, 'bounds'), 'bounds').length).toBeGreaterThan(
    3
  );
  expect(
    texts(field(manifestJson, 'notEstablished'), 'notEstablished').length
  ).toBeGreaterThan(3);
}

describe('TLA+ model of concurrent matchmaking', () => {
  test('every configuration is listed and every listed one exists', () => {
    const onDisk = readdirSync(TLA_DIR)
      .filter((name) => name.endsWith('.cfg'))
      .sort();
    expect(checks.map((check) => check.config).sort()).toEqual(onDisk);
    const modules = new Set(
      readdirSync(TLA_DIR).filter((name) => name.endsWith('.tla'))
    );
    for (const check of checks) {
      expect(modules.has(check.module), check.id).toBe(true);
    }
  });

  test('each safety property passes, liveness holds, and each guard has a mutant that breaks it', () => {
    expectCoverage();
  });

  runModelChecks('one counterexample');
});
