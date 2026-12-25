import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readTlcManifest } from '@platform/sync-engine-harness/formal-tools';
import * as z from 'zod';
import { MUTANTS } from '../scripts/mutation-evidence';

const PACKAGE_DIR = join(import.meta.dirname, '..');
const REPO_DIR = join(import.meta.dirname, '../../../..');

const mutantSchema = z.object({
  id: z.string(),
  description: z.string(),
  killedBy: z.string(),
});

const invariantSchema = z.object({
  id: z.string(),
  title: z.string(),
  claim: z.string(),
  floor: z.array(z.string()),
  lean: z.array(z.string()),
  tla: z.array(z.object({ config: z.string(), property: z.string() })),
  enforcement: z.array(z.string()),
  conformance: z.array(z.string()),
  dst: z.array(z.string()),
  infrastructure: z.array(z.string()),
  mutants: z.array(mutantSchema),
  assumptions: z.array(z.string()),
  limitations: z.array(z.string()),
});

const assuranceSchema = z.object({
  strengthClasses: z.array(z.string()),
  unavailable: z.array(z.string()),
  invariants: z.array(invariantSchema),
});

const leanSchema = z.object({
  theorems: z.array(z.object({ name: z.string() })),
});

type Invariant = z.infer<typeof invariantSchema>;

function readJson<T>(path: string, schema: z.ZodType<T>): T {
  return schema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

const assurance = readJson(
  join(PACKAGE_DIR, 'assurance/assurance-case.json'),
  assuranceSchema
);
const leanManifest = readJson(
  join(PACKAGE_DIR, 'formal/lean/manifest.json'),
  leanSchema
);
const tlaManifest = readTlcManifest();

function evidenceFiles(invariant: Invariant): readonly string[] {
  return [
    ...invariant.enforcement,
    ...invariant.conformance,
    ...invariant.dst,
    ...invariant.infrastructure,
    ...invariant.mutants.map((mutant) => mutant.killedBy),
  ];
}

function backedClasses(invariant: Invariant): ReadonlySet<string> {
  const classes = new Set<string>();
  if (invariant.lean.length > 0) classes.add('machine-checked-proof');
  if (invariant.tla.length > 0) classes.add('bounded-model-checking');
  if (invariant.enforcement.length > 0) classes.add('runtime-enforced');
  if (invariant.dst.length > 0) classes.add('empirically-tested');
  return classes;
}

test('every invariant in the assurance case has a unique SYNC-XX identifier', () => {
  const ids = assurance.invariants.map((invariant) => invariant.id);
  expect(ids.length).toBeGreaterThan(0);
  expect(new Set(ids).size).toBe(ids.length);
  for (const id of ids) expect(id).toMatch(/^SYNC-\d\d$/);
});

test('every evidence file the assurance case cites exists', () => {
  for (const invariant of assurance.invariants) {
    for (const file of evidenceFiles(invariant)) {
      expect(existsSync(join(REPO_DIR, file)), `${invariant.id}: ${file}`).toBe(
        true
      );
    }
  }
});

test('every Lean theorem the assurance case cites is in the proof manifest', () => {
  const proved = new Set(leanManifest.theorems.map((theorem) => theorem.name));
  for (const invariant of assurance.invariants) {
    for (const theorem of invariant.lean) {
      expect(proved.has(theorem), `${invariant.id}: ${theorem}`).toBe(true);
    }
  }
});

test('every TLA+ property the assurance case cites is a passing check in the model manifest', () => {
  for (const invariant of assurance.invariants) {
    for (const { config, property } of invariant.tla) {
      const passing = tlaManifest.checks.some(
        (check) =>
          check.config === config &&
          check.expect === 'pass' &&
          (check.properties ?? []).includes(property)
      );
      expect(passing, `${invariant.id}: ${config} ${property}`).toBe(true);
    }
  }
});

test('each cited mutant has an executable violation check or a matching injection target', () => {
  for (const invariant of assurance.invariants) {
    for (const mutant of invariant.mutants) {
      expect(mutant.description.length).toBeGreaterThan(0);
      const registered = mutant.id.startsWith('model-')
        ? [...tlaManifest.checks, ...tlaManifest.nightly].some(
            (check) =>
              check.expect === 'violation' &&
              !!check.violates &&
              mutant.killedBy ===
                'platform/sync-engine/sync-engine-harness/formal/tla/' +
                  check.config
          )
        : MUTANTS.some(
            (target) =>
              target.id === mutant.id &&
              mutant.killedBy ===
                'platform/sync-engine/sync-engine-harness/' + target.test
          );
      expect(registered, mutant.id).toBe(true);
    }
  }
});

test('no invariant claims a strength its evidence does not back, and none claims one that is unavailable', () => {
  for (const invariant of assurance.invariants) {
    const backed = backedClasses(invariant);
    for (const claimed of invariant.floor) {
      expect(assurance.strengthClasses).toContain(claimed);
      expect(assurance.unavailable, invariant.id).not.toContain(claimed);
      expect(backed.has(claimed), `${invariant.id} claims ${claimed}`).toBe(
        true
      );
    }
  }
});

test('an invariant with no machine-checked or model-checked evidence says so and states its limits', () => {
  for (const invariant of assurance.invariants) {
    const strong = invariant.floor.some(
      (name) =>
        name === 'machine-checked-proof' || name === 'bounded-model-checking'
    );
    if (!strong) {
      expect(invariant.limitations.length, invariant.id).toBeGreaterThan(0);
    }
    expect(invariant.claim.length).toBeGreaterThan(0);
  }
});

test('the conformance observer reports every invariant the assurance case ties to it', () => {
  const observer = readFileSync(
    join(PACKAGE_DIR, 'src/abstract-state.ts'),
    'utf8'
  );
  for (const invariant of assurance.invariants) {
    if (
      invariant.conformance.some((file) => file.endsWith('abstract-state.ts'))
    )
      expect(observer, invariant.id).toContain(invariant.id);
  }
});
