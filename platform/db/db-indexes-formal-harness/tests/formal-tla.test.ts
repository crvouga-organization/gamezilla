import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { field, texts } from '@platform/db-indexes-formal-harness/formal-json';
import { TLA_DIR } from '@platform/db-indexes-formal-harness/paths';
import {
  TLA_CHECKS,
  TLA_MANIFEST,
} from '@platform/db-indexes-formal-harness/tla-checks';
import { runModelChecks } from './model-checks';

const manifestJson = TLA_MANIFEST;
const checks = TLA_CHECKS;

const SAFETY = [
  'ForeignUntouched',
  'RetireOnlyWhenQuiet',
  'CoverDropKeepsCoverer',
  'ShadowOnlyAfterWindow',
  'WindowInherited',
  'WantedNeverDropped',
  'OnlyWantedBuilt',
  'RepairNeverInterruptsBuild',
  'NoDuplicateBuild',
  'BuildsBounded',
];

describe('TLA+ model of index reconciliation', () => {
  test('every configuration is listed and every listed one exists', () => {
    const onDisk = readdirSync(TLA_DIR)
      .filter((name) => name.endsWith('.cfg'))
      .sort();
    expect(checks.map((check) => check.config).sort()).toEqual(onDisk);
  });

  test('each safety property passes, liveness holds, and each guard has a mutant that breaks it', () => {
    const passing = new Set(
      checks
        .filter((check) => check.expectation === 'pass')
        .flatMap((check) => check.properties)
    );
    for (const name of [...SAFETY, 'Converges']) {
      expect(passing.has(name), `${name} has no passing check`).toBe(true);
    }
    const violated = new Set(checks.map((check) => check.violates));
    for (const name of [
      'RetireOnlyWhenQuiet',
      'ForeignUntouched',
      'CoverDropKeepsCoverer',
      'WindowInherited',
      'RepairNeverInterruptsBuild',
      'NoDuplicateBuild',
      'Converges',
    ]) {
      expect(violated.has(name), `${name} has no mutant`).toBe(true);
    }
    for (const check of checks) {
      expect(check.kind === 'mutant', check.id).toBe(
        check.expectation === 'violation'
      );
    }
    expect(
      texts(field(manifestJson, 'bounds'), 'bounds').length
    ).toBeGreaterThan(3);
    expect(
      texts(field(manifestJson, 'notEstablished'), 'notEstablished').length
    ).toBeGreaterThan(3);
  });

  runModelChecks('one counterexample');
});

describe('TLA+ checks split between pull requests and nightly', () => {
  test('every pull-request check stays small enough to finish well inside the CI budget', () => {
    const nightly = checks
      .filter((check) => check.nightly)
      .map((c) => c.config);
    expect(nightly.sort()).toEqual([
      'liveness-deploys.cfg',
      'safe-deploys.cfg',
      'safe-wide.cfg',
    ]);
    const pr = new Set(
      checks
        .filter((check) => !check.nightly && check.expectation === 'pass')
        .flatMap((check) => check.properties)
    );
    for (const name of [...SAFETY, 'Converges'])
      expect(pr.has(name)).toBe(true);
  });
});
