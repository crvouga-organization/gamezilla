import { expect, test } from 'bun:test';
import ts from 'typescript';
import { analyzeDbc } from './dbc-analyze';
import { detectContractRegressions } from './dbc-regression';
import { DBC_RULE_IDS, DBC_RULES, type DbcRuleId } from './dbc-rules';
import { analyzeDbcWithTypeChecker } from './dbc-type-check';

const SRC = 'product/games/pong/pong-shared/src/sample.ts';

function rulesIn(source: string, path = SRC): readonly DbcRuleId[] {
  return analyzeDbc(path, source).map((f) => f.rule);
}

function typeCheckRules(source: string, path = SRC): readonly DbcRuleId[] {
  const fileName = '/virtual/' + path;
  const compilerOptions: ts.CompilerOptions = {
    strict: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    noLib: true,
  };
  const sf = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.ESNext,
    true
  );
  const host = ts.createCompilerHost(compilerOptions);
  const baseGet = host.getSourceFile.bind(host);
  host.getSourceFile = (name, version) =>
    name === fileName ? sf : baseGet(name, version);
  host.fileExists = (name) => name === fileName;
  host.readFile = (name) => (name === fileName ? source : undefined);
  const program = ts.createProgram([fileName], compilerOptions, host);
  const checked = program.getSourceFile(fileName);
  if (checked === undefined) throw new Error('missing virtual file');
  return analyzeDbcWithTypeChecker(checked, program.getTypeChecker(), path).map(
    (f) => f.rule
  );
}

test('DBC rule catalog matches rule identifier list', () => {
  expect(DBC_RULES.map((r) => r.id)).toEqual([...DBC_RULE_IDS]);
});

test('DBC-1 rejects competing assertion modules, console.assert, noop, and duplicates', () => {
  expect(rulesIn("import assert from 'node:assert/strict';")).toContain(
    'DBC-1-CANONICAL-ASSERT'
  );
  expect(rulesIn('console.assert(x > 0, "bad");')).toContain(
    'DBC-1-CANONICAL-ASSERT'
  );
  expect(rulesIn('const a = Assert.noop();')).toContain(
    'DBC-1-CANONICAL-ASSERT'
  );
  expect(rulesIn("const a = Assert.withErrorMode('noop');")).toContain(
    'DBC-1-CANONICAL-ASSERT'
  );
  expect(rulesIn('setHotAssertsEnabled(false);')).toContain(
    'DBC-1-CANONICAL-ASSERT'
  );
  expect(
    rulesIn('function invariant(ok: boolean) { if (!ok) throw 1; }')
  ).toContain('DBC-1-CANONICAL-ASSERT');
  expect(
    rulesIn("import { assert } from '@platform/assert-shared/singleton';")
  ).toEqual([]);
});

test('DBC-2 rejects tautologies, empty messages, unreachable, duplicates, and restatements', () => {
  expect(rulesIn("assert.ok(true, 'always passes');")).toContain(
    'DBC-2-VACUOUS-ASSERT'
  );
  expect(rulesIn("assert.ok(!false, 'always passes');")).toContain(
    'DBC-2-VACUOUS-ASSERT'
  );
  expect(rulesIn("assert.ok(x === x, 'self equality');")).toContain(
    'DBC-2-VACUOUS-ASSERT'
  );
  expect(rulesIn("assert.equals(x, x, 'self equals');")).toContain(
    'DBC-2-VACUOUS-ASSERT'
  );
  expect(rulesIn("assert.defined('literal', 'always defined');")).toContain(
    'DBC-2-VACUOUS-ASSERT'
  );
  expect(rulesIn("assert.ok(x > 0, '');")).toContain('DBC-2-VACUOUS-ASSERT');
  expect(
    rulesIn("function f(x: number) { return x; assert.ok(x > 0, 'dead'); }")
  ).toContain('DBC-2-VACUOUS-ASSERT');
  expect(
    rulesIn(
      "function f(a: number, b: number) { const r = a + b; assert.ok(r === a + b, 'restates impl'); return r; }"
    )
  ).toContain('DBC-2-VACUOUS-ASSERT');
  expect(
    rulesIn(
      "function f(x: number) { assert.ok(x > 0, 'pos'); assert.ok(x > 0, 'pos'); return x; }"
    )
  ).toContain('DBC-2-VACUOUS-ASSERT');
  expect(
    rulesIn(
      "function f(x: number) { assert.positive(x, 'x must be positive'); return x + 1; }"
    )
  ).toEqual([]);
});

test('DBC-3 rejects assertions containing side effects', () => {
  expect(rulesIn("assert.ok((x = 1) > 0, 'mutates x');")).toContain(
    'DBC-3-SIDE-EFFECT-ASSERT'
  );
  expect(rulesIn("assert.ok(x++ > 0, 'increments x');")).toContain(
    'DBC-3-SIDE-EFFECT-ASSERT'
  );
  expect(
    rulesIn(
      "import { present } from '@platform/assert-shared/present';\npresent(items.pop(), 'mutates items');"
    )
  ).toContain('DBC-3-SIDE-EFFECT-ASSERT');
  expect(
    rulesIn(
      "import { present } from '@platform/assert-shared/present';\npresent(await fetchRow(), 'awaits inside assert');"
    )
  ).toContain('DBC-3-SIDE-EFFECT-ASSERT');
  expect(
    rulesIn(
      "import { present } from '@platform/assert-shared/present';\nconst head = items.pop(); present(head, 'popped item');"
    )
  ).toEqual([]);
});

test('DBC-4 rejects swallowing invariant assertions inside try/catch', () => {
  expect(
    rulesIn(
      "import { present } from '@platform/assert-shared/present';\nfunction f(x: number | undefined) { try { return present(x, 'x'); } catch { return null; } }"
    )
  ).toContain('DBC-4-SWALLOWED-ASSERT');
  expect(
    rulesIn(
      "import { present } from '@platform/assert-shared/present';\nfunction f(x: number | undefined) { try { return present(x, 'x'); } catch (e) { throw e; } }"
    )
  ).toEqual([]);
});

test('DBC-5 rejects preconditions placed after dependent use', () => {
  expect(
    rulesIn(
      "function f(x: { v: number }) { const a = x.v; assert.defined(x, 'x required'); return a; }"
    )
  ).toContain('DBC-5-PRECONDITION-ORDER');
  expect(
    rulesIn(
      "function f(x: { v: number }) { assert.defined(x, 'x required'); const a = x.v; return a; }"
    )
  ).toEqual([]);
});

test('DBC-6 rejects uncovered successful return paths when postconditions exist', () => {
  expect(
    rulesIn(
      "function f(flag: boolean, a: number, b: number) { if (flag) { return a; } assert.positive(b, 'b positive'); return b; }"
    )
  ).toContain('DBC-6-POSTCONDITION-PATHS');
  expect(
    rulesIn(
      "function f(flag: boolean, a: number, b: number) { if (flag) { assert.positive(a, 'a positive'); return a; } assert.positive(b, 'b positive'); return b; }"
    )
  ).toEqual([]);
});

test('DBC-7 rejects unguarded dynamic division and modulo', () => {
  expect(
    rulesIn('function f(a: number, b: number) { return a / b; }')
  ).toContain('DBC-7-NUMERIC-PRECONDITION');
  expect(
    rulesIn(
      "function f(a: number, b: number) { assert.positive(b, 'divisor positive'); return a / b; }"
    )
  ).toEqual([]);
  expect(
    rulesIn(
      'function f(a: number, b: number) { if (b === 0) return 0; return a / b; }'
    )
  ).toEqual([]);
  expect(
    rulesIn('function f(a: number) { return a / (1024 * 1024); }')
  ).toEqual([]);
});

test('DBC-8 rejects unguarded dynamic allocations', () => {
  expect(rulesIn('function f(n: number) { return new Array(n); }')).toContain(
    'DBC-8-BOUNDED-ALLOCATION'
  );
  expect(
    rulesIn('function f(n: number) { return Array.from({ length: n }); }')
  ).toContain('DBC-8-BOUNDED-ALLOCATION');
  expect(
    rulesIn(
      "function f(n: number) { assert.inRange(n, 0, 1000, 'bounded n'); return new Array(n); }"
    )
  ).toEqual([]);
});

test('DBC-9 requires stateful class mutations to enforce invariants', () => {
  expect(
    rulesIn('class Counter { n = 0; inc(d: number) { this.n += d; } }')
  ).toContain('DBC-9-STATE-INVARIANT');
  expect(
    rulesIn(
      "class Counter { n = 0; inc(d: number) { assert.positive(d, 'delta positive'); this.n += d; } }"
    )
  ).toEqual([]);
});

test('DBC-10 type-aware checks reject silent exhaustive defaults, hotAssert narrowing, and literal-true ok', () => {
  const silentDefault = `
    type Phase = 'idle' | 'run';
    function f(p: Phase): number {
      switch (p) {
        case 'idle': return 0;
        case 'run': return 1;
        default: return 2;
      }
    }
  `;
  expect(typeCheckRules(silentDefault)).toContain('DBC-10-EXHAUSTIVE-UNION');

  const safeDefault = `
    declare const assert: { never(v: never, msg: string): never };
    type Phase = 'idle' | 'run';
    function f(p: Phase): number {
      switch (p) {
        case 'idle': return 0;
        case 'run': return 1;
        default: return assert.never(p, 'unhandled phase');
      }
    }
  `;
  expect(typeCheckRules(safeDefault)).toEqual([]);

  const hotNarrow = `
    declare function hotAssert(): { defined<T>(v: T | undefined, msg: string): asserts v is T };
    function f(x: string | undefined) {
      hotAssert().defined(x, 'must exist');
      return x;
    }
  `;
  expect(typeCheckRules(hotNarrow)).toContain('DBC-10-EXHAUSTIVE-UNION');

  const staticTrue = `
    declare const assert: { ok(c: boolean, msg: string): asserts c };
    function f() {
      const always = true as const;
      assert.ok(always, 'static true');
    }
  `;
  expect(typeCheckRules(staticTrue)).toContain('DBC-2-VACUOUS-ASSERT');
});

const CHARGE_BASE = `
  function charge(amount: number, balance: number) {
    assert.positiveInteger(amount, 'amount must be positive int');
    assert.ok(balance > amount && amount > 0, 'sufficient balance');
    return balance - amount;
  }
`;

test('DBC-11 detects removed assertions and weakened predicates', () => {
  const removed = `
    function charge(amount: number, balance: number) {
      assert.ok(balance > amount && amount > 0, 'sufficient balance');
      return balance - amount;
    }
  `;
  const weakenedPred = `
    function charge(amount: number, balance: number) {
      assert.positiveInteger(amount, 'amount must be positive int');
      assert.ok(balance > amount, 'sufficient balance');
      return balance - amount;
    }
  `;
  expect(
    detectContractRegressions({
      path: SRC,
      beforeText: CHARGE_BASE,
      afterText: removed,
    }).map((f) => f.kind)
  ).toContain('removed');
  expect(
    detectContractRegressions({
      path: SRC,
      beforeText: CHARGE_BASE,
      afterText: weakenedPred,
    }).map((f) => f.kind)
  ).toContain('weakened-predicate');
  expect(
    detectContractRegressions({
      path: SRC,
      beforeText: CHARGE_BASE,
      afterText: removed,
      changedPaths: [
        'product/billing/specs/charge.feature',
        'product/games/pong/pong-shared/tests/charge.test.ts',
      ],
    })
  ).toEqual([]);
  expect(
    detectContractRegressions({
      path: SRC,
      beforeText: CHARGE_BASE,
      afterText: removed,
      changedPaths: ['product/games/pong/pong-shared/tests/charge.test.ts'],
    }).length
  ).toBeGreaterThan(0);
});

test('DBC-11 detects weakened methods and downgraded assertion tiers', () => {
  const weakenedMethod = `
    function charge(amount: number, balance: number) {
      assert.number(amount, 'amount must be number');
      assert.ok(balance > amount && amount > 0, 'sufficient balance');
      return balance - amount;
    }
  `;
  const downgradedTier = `
    function charge(amount: number, balance: number) {
      hotAssert().positiveInteger(amount, 'amount must be positive int');
      assert.ok(balance > amount && amount > 0, 'sufficient balance');
      return balance - amount;
    }
  `;
  expect(
    detectContractRegressions({
      path: SRC,
      beforeText: CHARGE_BASE,
      afterText: weakenedMethod,
    }).map((f) => f.kind)
  ).toContain('weakened-method');
  expect(
    detectContractRegressions({
      path: SRC,
      beforeText: CHARGE_BASE,
      afterText: downgradedTier,
    }).map((f) => f.kind)
  ).toContain('downgraded-tier');
});

test('DBC-11 permits swallowed-assert and callback-to-loop repairs', () => {
  const beforeSwallow = `
    function check(state: { ok: boolean }) {
      try {
        assertValid(state);
        return true;
      } catch {
        return false;
      }
    }
  `;
  const afterSwallow = `
    function check(state: { ok: boolean }) {
      return state.ok;
    }
  `;
  expect(
    detectContractRegressions({
      path: SRC,
      beforeText: beforeSwallow,
      afterText: afterSwallow,
    })
  ).toEqual([]);

  const beforeCallback = `
    function pick(items: readonly string[], n: number) {
      return Array.from({ length: n }, (_, i) => present(items[i], 'item'));
    }
  `;
  const afterLoop = `
    function pick(items: readonly string[], n: number) {
      assert.nonNegativeInteger(n, 'n non-negative');
      const out: string[] = [];
      for (let i = 0; i < n; i += 1) out.push(present(items[i], 'item'));
      return out;
    }
  `;
  expect(
    detectContractRegressions({
      path: SRC,
      beforeText: beforeCallback,
      afterText: afterLoop,
    })
  ).toEqual([]);
});

test('DBC-11 permits tautology replacement while blocking unreplaced deletion', () => {
  const beforeTautology = `
    function run(active: boolean, onErr: (() => void) | undefined) {
      if (!active) return false;
      assert.ok(active, 'must be active');
      return Boolean(onErr);
    }
  `;
  const replacedTautology = `
    function run(active: boolean, onErr: (() => void) | undefined) {
      if (!active) return false;
      assert.defined(onErr, 'error handler required');
      return Boolean(onErr);
    }
  `;
  const deletedTautology = `
    function run(active: boolean, onErr: (() => void) | undefined) {
      if (!active) return false;
      return Boolean(onErr);
    }
  `;
  expect(
    detectContractRegressions({
      path: SRC,
      beforeText: beforeTautology,
      afterText: replacedTautology,
    })
  ).toEqual([]);
  expect(
    detectContractRegressions({
      path: SRC,
      beforeText: beforeTautology,
      afterText: deletedTautology,
    }).map((f) => f.kind)
  ).toContain('removed');
});
