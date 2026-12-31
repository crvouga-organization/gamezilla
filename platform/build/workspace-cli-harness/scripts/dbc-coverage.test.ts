import { expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { analyzeDbc, measureFileContracts } from './dbc-analyze';
import { measureRepositoryDbc } from './dbc-coverage';
import { dbcViolations } from './dbc-lint';
import { DBC_RULE_IDS, DBC_RULES, dbcRule } from './dbc-rules';
import { P10_ENFORCEMENT_FILES } from './p10-config-policy';

test('measureRepositoryDbc exports a structured report builder', () => {
  expect(typeof measureRepositoryDbc).toBe('function');
});

test('every DBC implementation file is protected in P10_ENFORCEMENT_FILES', () => {
  const dbcImpl = readdirSync(import.meta.dir)
    .filter(
      (name) =>
        name.startsWith('dbc-') &&
        name.endsWith('.ts') &&
        !name.endsWith('.test.ts') &&
        name !== 'dbc-scripted-mutants.ts'
    )
    .map((name) => `platform/build/workspace-cli-harness/scripts/${name}`)
    .sort();
  expect(
    P10_ENFORCEMENT_FILES.filter((p) => p.includes('/scripts/dbc-')).sort()
  ).toEqual(dbcImpl);
});

test('every DBC rule has a unique identifier, title, assurance level, and explicit limits', () => {
  expect(DBC_RULES.map((r) => r.id)).toEqual([...DBC_RULE_IDS]);
  for (const id of DBC_RULE_IDS) {
    const entry = dbcRule(id);
    expect(entry.title.length).toBeGreaterThan(3);
    expect(entry.remedy.length).toBeGreaterThan(10);
    expect(entry.limits.length).toBeGreaterThan(10);
    expect(['proof', 'type-aware', 'approximation']).toContain(entry.assurance);
  }
});

test('dbcViolations formats actionable diagnostics with path, line, rule id, and remedy', () => {
  const issues = dbcViolations({
    sources: [
      {
        path: 'product/games/pong/pong-shared/src/calc.ts',
        text: 'export function ratio(a: number, b: number) { return a / b; }',
      },
    ],
  });
  expect(issues.length).toBe(1);
  expect(issues[0]).toContain('product/games/pong/pong-shared/src/calc.ts:1:');
  expect(issues[0]).toContain('DBC-7-NUMERIC-PRECONDITION');
  expect(issues[0]).toContain('assert.positive');
});

test('measureFileContracts counts assertions, non-trivial functions, and stateful coverage', () => {
  const sample = `
    import { assert } from '@platform/assert-shared/singleton';
    export class Ledger {
      balance = 0;
      deposit(amount: number) {
        assert.positiveInteger(amount, 'deposit must be positive');
        this.balance += amount;
        assert.nonNegativeInteger(this.balance, 'balance remains non-negative');
      }
    }
  `;
  expect(
    analyzeDbc('product/games/pong/pong-shared/src/ledger.ts', sample)
  ).toEqual([]);
  const metrics = measureFileContracts(
    'product/games/pong/pong-shared/src/ledger.ts',
    sample
  );
  expect(metrics.assertions).toBe(2);
  expect(metrics.statefulMethods).toBe(1);
  expect(metrics.coveredStatefulMethods).toBe(1);
});

for (const expression of ['this.n++', '--this.n', "this['n'] += 1"]) {
  test('state checks include returned classes and ' + expression, () => {
    const path = 'platform/std/sample-shared/src/counter.ts';
    const source =
      'function build() { return class { n=0; bump(){' + expression + '} }; }';
    expect(analyzeDbc(path, source).map((f) => f.rule)).toContain(
      'DBC-9-STATE-INVARIANT'
    );
    expect(measureFileContracts(path, source).statefulMethods).toBe(1);
    expect(
      measureFileContracts(path, source.replace(expression, 'return -this.n'))
        .statefulMethods
    ).toBe(0);
  });
}
