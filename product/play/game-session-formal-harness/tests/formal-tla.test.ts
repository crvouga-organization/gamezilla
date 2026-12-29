import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { field, texts } from '@product/game-session-formal-harness/formal-json';
import { TLA_DIR } from '@product/game-session-formal-harness/paths';
import { checks, manifestJson, runModelChecks } from './model-checks';

const SAFETY = [
  'MoveByOwner',
  'MoveAppliedWhereIntended',
  'MoveAppliedOnce',
  'MovesInOrder',
  'MovesOnlyWhileActive',
  'NoMoveAfterTimeUp',
  'MovesNeedAvailability',
  'FinishOnce',
  'ResultStable',
  'TimeoutOnlyWhenLate',
  'ClaimOnlyWhenAway',
  'CancelOnlyAllowed',
  'ReplacedOnlyWhenFinished',
  'ScheduleMatchesSession',
];

const GUARDED = [
  'MoveByOwner',
  'MoveAppliedWhereIntended',
  'MoveAppliedOnce',
  'MovesOnlyWhileActive',
  'NoMoveAfterTimeUp',
  'MovesNeedAvailability',
  'FinishOnce',
  'TimeoutOnlyWhenLate',
  'ClaimOnlyWhenAway',
  'CancelOnlyAllowed',
  'ReplacedOnlyWhenFinished',
  'Progress',
];

function keys(value: unknown): readonly string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('expected an object');
  return Object.keys(value);
}

function configText(config: string): string {
  return readFileSync(join(TLA_DIR, config), 'utf8');
}

function configurationsMatchDisk(): void {
  const onDisk = readdirSync(TLA_DIR)
    .filter((name) => name.endsWith('.cfg'))
    .sort();
  expect(checks.map((check) => check.config).sort()).toEqual(onDisk);
}

function propertiesCovered(): void {
  const passing = new Set(
    checks
      .filter((check) => check.expectation === 'pass')
      .flatMap((check) => check.properties)
  );
  for (const name of [...SAFETY, 'Progress']) {
    expect(passing.has(name), `${name} has no passing check`).toBe(true);
  }
  const violated = new Set(checks.map((check) => check.violates));
  for (const name of GUARDED) {
    expect(violated.has(name), `${name} has no mutant`).toBe(true);
  }
}

function checksWellFormed(): void {
  for (const check of checks) {
    expect(check.kind === 'mutant', check.id).toBe(
      check.expectation === 'violation'
    );
    const source = configText(check.config);
    for (const property of check.properties) {
      expect(source, `${check.config} checks ${property}`).toMatch(
        new RegExp(`^\\s+${property}$`, 'm')
      );
    }
  }
  expect(texts(field(manifestJson, 'bounds'), 'bounds').length).toBeGreaterThan(
    3
  );
  expect(
    texts(field(manifestJson, 'notEstablished'), 'notEstablished').length
  ).toBeGreaterThan(3);
}

function everyGuardHasMutant(): void {
  const flags = keys(field(field(manifestJson, 'glossary'), 'flags'));
  for (const flag of flags) {
    const off = checks.some(
      (check) =>
        check.expectation === 'violation' &&
        new RegExp(`^\\s+${flag} = FALSE$`, 'm').test(configText(check.config))
    );
    expect(off, `${flag} is never switched off by a mutant`).toBe(true);
  }
}

describe('TLA+ model of game sessions', () => {
  test(
    'every configuration is listed and every listed one exists',
    configurationsMatchDisk
  );
  test(
    'each property passes somewhere and each guarded one has a mutant',
    propertiesCovered
  );
  test(
    'each check names its kind and checks what it lists, and the manifest states its limits',
    checksWellFormed
  );
  test(
    'every guard the model has is switched off by some mutant',
    everyGuardHasMutant
  );
  runModelChecks('one counterexample');
});
