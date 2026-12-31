import { expect, test } from 'bun:test';
import {
  parseTlcOutput,
  type TlcRun,
} from '@platform/formal-tools-server/tlc-output';
import {
  readTlcManifest,
  runTlcPool,
  tlcPassed,
} from '../scripts/formal-tools';

const manifest = readTlcManifest();

const configs = [...new Set(manifest.checks.map((check) => check.config))];

const pooled = runTlcPool(configs);

test('every TLC configuration passes or fails exactly as the manifest says', async () => {
  const results = await pooled;
  const byConfig = new Map<string, TlcRun | { readonly error: string }>();
  for (const [index, config] of configs.entries()) {
    const result = results[index];
    if (result === undefined) {
      throw new Error(`TLC produced no result for ${config}`);
    }
    byConfig.set(config, result);
  }
  for (const check of manifest.checks) {
    const result = byConfig.get(check.config);
    if (result === undefined) {
      throw new Error(`no TLC result for ${check.config}`);
    }
    if ('error' in result) {
      throw new Error(`${check.config}: ${result.error}`);
    }
    expect(
      tlcPassed(check, result),
      check.config + '\n' + result.output.slice(-1500)
    ).toBe(true);
  }
}, 280_000);

test('the manifest lists a safety, a liveness and a mutant check, and every mutant names the property it violates', () => {
  const kinds = new Set(manifest.checks.map((check) => check.kind));
  expect([...kinds].sort()).toEqual(['liveness', 'mutant', 'safety']);
  for (const check of [...manifest.checks, ...manifest.nightly]) {
    expect(check.expect === 'violation').toBe(check.kind === 'mutant');
    if (check.kind === 'mutant') {
      expect(check.violates).toBeDefined();
      expect(check.violationMessage).toBeDefined();
    }
  }
});

test('a process failure cannot stand in for a model counterexample or completed proof', () => {
  const mutant = manifest.checks.find((check) => check.kind === 'mutant');
  const safety = manifest.checks.find((check) => check.kind === 'safety');
  if (!mutant?.violationMessage || !safety)
    throw new Error('Missing TLC checks');
  expect(
    tlcPassed(
      mutant,
      parseTlcOutput(mutant.config, null, mutant.violationMessage)
    )
  ).toBe(false);
  expect(
    tlcPassed(mutant, parseTlcOutput(mutant.config, 1, 'out of memory'))
  ).toBe(false);
  expect(tlcPassed(safety, parseTlcOutput(safety.config, 0, ''))).toBe(false);
});
