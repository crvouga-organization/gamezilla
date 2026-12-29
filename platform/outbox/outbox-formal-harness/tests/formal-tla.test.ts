import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import {
  field,
  text,
  texts,
} from '@platform/outbox-formal-harness/formal-json';
import { TLA_DIR } from '@platform/outbox-formal-harness/paths';
import { checks, manifestJson, runModelChecks } from './model-checks';

const VIOLATING_KINDS = new Set(['mutant', 'finding', 'reliance', 'guard']);
const PASSING_KINDS = new Set(['safety', 'liveness', 'redundant']);

function entries(section: string): readonly (readonly [string, unknown])[] {
  const value = field(manifestJson, section);
  if (typeof value !== 'object' || value === null) {
    throw new Error(`${section} must be an object`);
  }
  return Object.entries(value);
}

function described(section: string): ReadonlySet<string> {
  const value = entries(section);
  for (const [config, why] of value) {
    expect(text(why, `${section}.${config}`).length, config).toBeGreaterThan(
      60
    );
  }
  return new Set(value.map(([config]) => config));
}

const DELIVERY_SAFETY = [
  'AtMostOnce',
  'StaleHolderNeverCompletes',
  'StaleHolderNeverWrites',
  'NoLeaseStolen',
  'RunsOnlyWhenDue',
  'PostCommitOnce',
  'ProcessedOnlyByHandler',
];
const ROUND_SAFETY = [
  'WatermarkSound',
  'RoundsExclusive',
  'RecurringOncePerSlot',
];
const GUARDED = [
  'AtMostOnce',
  'StaleHolderNeverCompletes',
  'StaleHolderNeverWrites',
  'NoLeaseStolen',
  'RunsOnlyWhenDue',
  'AllDelivered',
  'WatermarkSound',
  'RoundsExclusive',
  'RecurringOncePerSlot',
  'AllMaterialized',
];

function expectEveryPropertyCovered(): void {
  const passing = new Set(
    checks
      .filter((check) => check.kind === 'safety' || check.kind === 'liveness')
      .flatMap((check) => check.properties)
  );
  for (const name of [
    ...DELIVERY_SAFETY,
    ...ROUND_SAFETY,
    'AllDelivered',
    'AllMaterialized',
  ]) {
    expect(passing.has(name), `${name} has no passing check`).toBe(true);
  }
  const mutated = new Set(
    checks
      .filter((check) => check.kind === 'mutant')
      .map((check) => check.violates)
  );
  for (const name of GUARDED) {
    expect(mutated.has(name), `${name} has no mutant`).toBe(true);
  }
}

function expectEveryViolationExplained(): void {
  for (const check of checks) {
    expect(
      VIOLATING_KINDS.has(check.kind) || PASSING_KINDS.has(check.kind),
      check.id
    ).toBe(true);
    expect(VIOLATING_KINDS.has(check.kind), check.id).toBe(
      check.expectation === 'violation'
    );
  }
  const explained = [
    ...described('mutants'),
    ...described('findings'),
    ...described('reliance'),
  ];
  expect(explained.sort()).toEqual(
    checks
      .filter((check) => ['mutant', 'finding', 'reliance'].includes(check.kind))
      .map((check) => check.config)
      .sort()
  );
  expect(texts(field(manifestJson, 'bounds'), 'bounds').length).toBeGreaterThan(
    3
  );
  expect(
    texts(field(manifestJson, 'notEstablished'), 'notEstablished').length
  ).toBeGreaterThan(3);
}

describe('TLA+ models of outbox delivery and drain rounds', () => {
  test('every configuration is listed once and every listed one exists', () => {
    const onDisk = readdirSync(TLA_DIR)
      .filter((name) => name.endsWith('.cfg'))
      .sort();
    expect(checks.map((check) => check.config).sort()).toEqual(onDisk);
    const modules = entries('modules').map(([name]) => name);
    for (const check of checks) {
      expect(modules, check.id).toContain(check.module);
      expect(
        check.config.startsWith(check.module.replace(/\.tla$/, '-')),
        check.id
      ).toBe(true);
    }
  });

  test('each property passes somewhere, each guard has a counterexample, and every violation is explained', () => {
    expectEveryPropertyCovered();
    expectEveryViolationExplained();
  });

  runModelChecks('one counterexample');
});
