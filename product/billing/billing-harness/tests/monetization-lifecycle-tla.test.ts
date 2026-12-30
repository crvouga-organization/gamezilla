import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { present } from '@product/billing-harness/present-value';
import {
  RECONCILIATION_TLA_DIR,
  runModuleTlcPool,
  type TlcResult,
} from '@product/billing-harness/reconciliation-tlc';

const MONETIZATION_MODULE = 'monetization.tla';

type MonetizationCheck = {
  readonly id: string;
  readonly config: string;
  readonly kind: 'safety' | 'liveness' | 'mutant';
  readonly expect: 'pass' | 'violation';
  readonly violatedInvariant?: string;
  readonly minDistinctStates?: number;
};

const MONETIZATION_CHECKS: readonly MonetizationCheck[] = [
  {
    id: 'monetization-safety',
    config: 'monetization-safety.cfg',
    kind: 'safety',
    expect: 'pass',
    minDistinctStates: 1000,
  },
  {
    id: 'monetization-capped',
    config: 'monetization-capped.cfg',
    kind: 'safety',
    expect: 'pass',
    minDistinctStates: 1000,
  },
  {
    id: 'monetization-liveness',
    config: 'monetization-liveness.cfg',
    kind: 'liveness',
    expect: 'pass',
  },
  {
    id: 'mutant-repeat-trial',
    config: 'monetization-mutant-repeat-trial.cfg',
    kind: 'mutant',
    expect: 'violation',
    violatedInvariant: 'NoSecondFreeTrial',
  },
  {
    id: 'mutant-price-overwrite',
    config: 'monetization-mutant-price-overwrite.cfg',
    kind: 'mutant',
    expect: 'violation',
    violatedInvariant: 'PriceVersionImmutability',
  },
  {
    id: 'mutant-ad-on-entry',
    config: 'monetization-mutant-ad-on-entry.cfg',
    kind: 'mutant',
    expect: 'violation',
    violatedInvariant: 'AdFreeGuarantee',
  },
  {
    id: 'mutant-entitlement-quota',
    config: 'monetization-mutant-entitlement-quota.cfg',
    kind: 'mutant',
    expect: 'violation',
    violatedInvariant: 'QuotaBoundInvariant',
  },
  {
    id: 'mutant-interrupt-game',
    config: 'monetization-mutant-interrupt-game.cfg',
    kind: 'mutant',
    expect: 'violation',
    violatedInvariant: 'ActiveGameNonInterruption',
  },
];

const spec = readFileSync(
  join(RECONCILIATION_TLA_DIR, MONETIZATION_MODULE),
  'utf8'
);

function assertCheckResult(check: MonetizationCheck, result: TlcResult): void {
  expect('error' in result ? result.error : '', check.id).toBe('');
  if ('error' in result) throw new Error(`${check.id}: ${result.error}`);
  if (check.expect === 'pass') {
    expect(result.exitCode, `${check.id}\n${result.output.slice(-1500)}`).toBe(
      0
    );
    expect(result.output, check.id).toContain(
      'Model checking completed. No error has been found.'
    );
    expect(result.distinctStates, check.id).not.toBeNull();
    if (check.minDistinctStates !== undefined) {
      expect(result.distinctStates ?? 0, check.id).toBeGreaterThan(
        check.minDistinctStates
      );
    }
    return;
  }
  expect(result.exitCode, `${check.id} must be violated`).not.toBe(0);
  const invariant = present(
    check.violatedInvariant,
    `${check.id}.violatedInvariant`
  );
  expect(result.output, check.id).toContain(
    `Invariant ${invariant} is violated.`
  );
}

test('monetization lifecycle TLC suite passes safety and liveness and catches all five mutants', async () => {
  const results = await runModuleTlcPool(
    MONETIZATION_MODULE,
    MONETIZATION_CHECKS.map((check) => check.config),
    undefined,
    'monetization'
  );
  for (const [index, check] of MONETIZATION_CHECKS.entries()) {
    const result = present(results[index], `results[${String(index)}]`);
    assertCheckResult(check, result);
  }
}, 60_000);

test('all eight monetization TLC configurations and invariants exist in the module', () => {
  expect(MONETIZATION_CHECKS).toHaveLength(8);
  for (const check of MONETIZATION_CHECKS) {
    const configPath = join(RECONCILIATION_TLA_DIR, check.config);
    expect(existsSync(configPath), check.config).toBe(true);
    if (check.violatedInvariant !== undefined) {
      const config = readFileSync(configPath, 'utf8');
      expect(spec, check.violatedInvariant).toContain(
        `\n${check.violatedInvariant} ==`
      );
      expect(config, check.config).toContain(
        `INVARIANT ${check.violatedInvariant}`
      );
    }
  }
});
