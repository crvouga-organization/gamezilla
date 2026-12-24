export const DBC_RULE_IDS = [
  'DBC-1-CANONICAL-ASSERT',
  'DBC-2-VACUOUS-ASSERT',
  'DBC-3-SIDE-EFFECT-ASSERT',
  'DBC-4-SWALLOWED-ASSERT',
  'DBC-5-PRECONDITION-ORDER',
  'DBC-6-POSTCONDITION-PATHS',
  'DBC-7-NUMERIC-PRECONDITION',
  'DBC-8-BOUNDED-ALLOCATION',
  'DBC-9-STATE-INVARIANT',
  'DBC-10-EXHAUSTIVE-UNION',
  'DBC-11-CONTRACT-REGRESSION',
] as const;

export type DbcRuleId = (typeof DBC_RULE_IDS)[number];

export type DbcFinding = {
  readonly rule: DbcRuleId;
  readonly line: number;
  readonly message: string;
};

type DbcAssurance = 'proof' | 'type-aware' | 'approximation';

export type DbcRule = {
  readonly id: DbcRuleId;
  readonly title: string;
  readonly violation: string;
  readonly remedy: string;
  readonly assurance: DbcAssurance;
  readonly limits: string;
};

type RuleFields = readonly [
  id: DbcRuleId,
  title: string,
  violation: string,
  remedy: string,
  assurance: DbcAssurance,
  limits: string,
];

function rule(fields: RuleFields): DbcRule {
  const [id, title, violation, remedy, assurance, limits] = fields;
  return { id, title, violation, remedy, assurance, limits };
}

export const DBC_RULES: readonly DbcRule[] = [
  rule([
    'DBC-1-CANONICAL-ASSERT',
    'Canonical assertion package only',
    'Importing `node:assert`, calling `console.assert`, defining duplicate `assert`/`invariant` primitives, calling `Assert.noop()`, or using `hotAssert()` for type narrowing.',
    'Use `@platform/assert-shared/singleton` (`assert`) or `@platform/assert-shared/present` (`present`); reserve `hotAssert()` for non-narrowing diagnostic invariants.',
    'proof',
    'Syntax and import verification is complete; aliasing across dynamic imports is blocked separately by P10-1-DYNAMIC-CODE.',
  ]),
  rule([
    'DBC-2-VACUOUS-ASSERT',
    'Meaningful, reachable, non-tautological assertions',
    'Tautological predicates (`true`, `x === x`), empty or trivial messages, unreachable assertions, consecutive duplicate assertions, or assertions that merely restate an initializer.',
    'Assert an independent semantic property, bound, or state invariant with an actionable diagnostic message.',
    'type-aware',
    'Syntactic tautologies, restatements, duplicates, and literal-true types are proven; arbitrary semantic equivalence of complex predicates is undecidable.',
  ]),
  rule([
    'DBC-3-SIDE-EFFECT-ASSERT',
    'Assertions are pure and side-effect free',
    'Assignments, `++`/`--`, `delete`, `await`/`yield`, or mutating collection/IO calls inside assertion arguments.',
    'Compute the value and perform effects before calling the assertion on the resulting binding.',
    'approximation',
    'Syntactic mutations, awaits, and known mutating methods are caught; opaque helper functions with hidden side effects require mutation testing and determinism lint.',
  ]),
  rule([
    'DBC-4-SWALLOWED-ASSERT',
    'Invariant violations are never swallowed',
    'A `try` block in production code containing an invariant assertion whose `catch` handler suppresses the failure without propagating `AssertCrashError`.',
    'Validate untrusted inputs with explicit guards or `Assert.validation()` before invariants, or rethrow `AssertCrashError` in `catch`.',
    'approximation',
    'Direct assertions inside `try` blocks are checked; assertions thrown by deep callees are enforced by server/client crash boundaries and mutation tests.',
  ]),
  rule([
    'DBC-5-PRECONDITION-ORDER',
    'Preconditions precede dependent operations',
    'Asserting a precondition on a binding after already dereferencing, indexing, dividing by, or mutating that binding in the same straight-line block.',
    'Move the precondition assertion above the first operation that depends on it.',
    'proof',
    'Intra-block statement ordering is proven; cross-function call ordering is verified dynamically and via callers.',
  ]),
  rule([
    'DBC-6-POSTCONDITION-PATHS',
    'Postconditions cover every successful exit path',
    'A function asserting a postcondition on one return path while another successful return path exits without asserting a postcondition.',
    'Assert postconditions on every successful return path or funnel successful returns through a single verified exit.',
    'proof',
    'Checks all `return` statements in the function body; null/undefined/error refusal returns are treated as non-value exits.',
  ]),
  rule([
    'DBC-7-NUMERIC-PRECONDITION',
    'Dynamic division and modulo require nonzero preconditions',
    'Dividing or taking modulo by a non-constant expression without a preceding nonzero guard or positive/nonzero assertion.',
    'Assert `assert.positive(divisor, ...)` or guard `if (divisor === 0)` before dividing or taking modulo.',
    'approximation',
    'Recognizes compile-time nonzero constants, local guards, and canonical assertions; cross-function nonzero invariants must be re-verified at consumer boundaries per TigerStyle.',
  ]),
  rule([
    'DBC-8-BOUNDED-ALLOCATION',
    'Dynamic allocations require explicit bounds',
    '`new Array(n)`, `Array.from({ length: n })`, `new Uint8Array(n)`, or `Buffer.alloc(n)` with an unguarded dynamic length.',
    'Assert `assert.inRange(n, 0, MAX, ...)` or `assert.nonNegativeInteger(n, ...)` or derive from an existing bounded `.length` before allocating.',
    'approximation',
    'Guards direct dynamic allocation lengths; collection growth inside loops is bounded by P10-2-UNBOUNDED-LOOP.',
  ]),
  rule([
    'DBC-9-STATE-INVARIANT',
    'Stateful class mutations enforce invariants',
    'A class method mutating instance state (`this.field = ...`) without asserting preconditions, postconditions, or class invariants.',
    'Assert state preconditions/invariants via `assert.*`, `hotAssert().*`, `present(...)`, or a dedicated `assert*` / `check*Invariant` method.',
    'approximation',
    'Requires executable contract presence on every state-mutating class method; semantic sufficiency of the invariant predicate is verified by PBT and mutation tests.',
  ]),
  rule([
    'DBC-10-EXHAUSTIVE-UNION',
    'Exhaustive union handling and sound narrowing',
    'A `switch` over a closed union with a dead `default:` that silently returns instead of `assert.never(...)`, or relying on prod-disabled `hotAssert()` for type narrowing.',
    'Call `assert.never(value, ...)` in exhaustive `default:` branches and use always-on `assert` for type narrowing.',
    'type-aware',
    'Proven using the TypeScript TypeChecker over the owning project configuration.',
  ]),
  rule([
    'DBC-11-CONTRACT-REGRESSION',
    'No unverified removal or weakening of contracts',
    'Removing an assertion, weakening an assertion predicate or tier, reducing contract coverage, or weakening enforcement without matching specification and verification changes.',
    'Preserve or strengthen contracts, or update both the owning `specs/**` specification and verification tests/mutants.',
    'proof',
    'Syntactic/AST contract diff across modified functions and ratcheted floors; semantic equivalence of rewritten predicates is additionally tested by mutation suites.',
  ]),
];

export const DBC_ENFORCEMENT_FILES: readonly string[] = [
  'analyze',
  'ast-helpers',
  'changed-regressions',
  'check-calls',
  'check-flow',
  'check-state',
  'coverage',
  'expr-helpers',
  'lint',
  'program',
  'regression',
  'regression-extract',
  'rules',
  'type-check',
].map((name) => `platform/build/workspace-cli-harness/scripts/dbc-${name}.ts`);

export function dbcRule(id: DbcRuleId): DbcRule {
  const found = DBC_RULES.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`unknown DBC rule ${id}`);
  return found;
}
