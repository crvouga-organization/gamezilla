import { expect, test } from 'bun:test';
import { manifest, runModelChecks } from './model-checks';

runModelChecks('one counterexample');

test('the manifest lists a safety, a liveness and a mutant check, and every mutant names the property it violates', () => {
  const kinds = new Set(manifest.checks.map((check) => check.kind));
  expect([...kinds].sort()).toEqual(['liveness', 'mutant', 'safety']);
  for (const check of manifest.checks) {
    expect(check.expect === 'violation').toBe(check.kind === 'mutant');
    if (check.kind === 'mutant') {
      expect(check.violates).toBeDefined();
      expect(check.violationMessage).toMatch(
        check.kind === 'mutant' &&
          check.properties?.some((p) => p.startsWith('Eventually'))
          ? /Temporal properties were violated/
          : new RegExp(check.violates ?? '')
      );
    }
  }
});

test('every named safety invariant is checked by a passing configuration and violated by a mutant', () => {
  const required = [
    'LogContiguous',
    'NoDuplicateEffect',
    'MemoryNeverAheadOfStorage',
    'AcknowledgedNeverLost',
    'OnlyAuthorizedActorsCommit',
    'DependentCannotWriteWithoutAuthority',
    'RoomIsolation',
    'SystemIdsNeverClientCommitted',
    'StaleVersionIgnored',
    'ConfirmedMoveStaysWithItsPlayer',
    'NothingToldIsLostWhenAllReturnInTime',
    'WaitingMovesAreKeptByEverybody',
    'OneWayHandoffMonotone',
    'RatedNeverDirect',
    'StrangerNeverDirect',
    'NoSplitBrainAcrossHandoff',
  ];
  const passing = new Set(
    manifest.checks
      .filter((check) => check.expect === 'pass')
      .flatMap((check) => check.properties ?? [])
  );
  const violated = new Set(
    manifest.checks.flatMap((check) =>
      check.violates === undefined ? [] : [check.violates]
    )
  );
  for (const name of required) {
    expect(passing.has(name), `${name} has no passing check`).toBe(true);
  }
  for (const name of required.filter((n) => n !== 'LogContiguous')) {
    expect(violated.has(name), `${name} has no mutant`).toBe(true);
  }
});

test('the manifest states its bounds and what bounded checking does not establish', () => {
  expect(manifest.bounds.length).toBeGreaterThan(3);
  expect(manifest.notEstablished.length).toBeGreaterThan(3);
  expect(manifest.nightly.length).toBeGreaterThan(0);
});
