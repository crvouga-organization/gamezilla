import {
  type Mutant,
  runMutations,
} from '@platform/property-shared/mutation-runner';

const callsFile =
  'platform/build/workspace-cli-harness/scripts/dbc-check-calls.ts';
const flowFile =
  'platform/build/workspace-cli-harness/scripts/dbc-check-flow.ts';
const stateFile =
  'platform/build/workspace-cli-harness/scripts/dbc-check-state.ts';
const regFile =
  'platform/build/workspace-cli-harness/scripts/dbc-regression.ts';
const testFile = 'scripts/dbc-analyze.test.ts';

const mutants: readonly Mutant[] = [
  {
    file: callsFile,
    test: testFile,
    id: 'allow-tautological-true',
    find: 'if (node.kind === ts.SyntaxKind.TrueKeyword) {',
    replace: 'if (false && node.kind === ts.SyntaxKind.TrueKeyword) {',
    evidence: /\(fail\) .*DBC-2 rejects tautologies/,
  },
  {
    file: callsFile,
    test: testFile,
    id: 'allow-side-effect-assert',
    find: 'if (effect !== undefined) {',
    replace: 'if (false && effect !== undefined) {',
    evidence: /\(fail\) .*DBC-3 rejects assertions containing side effects/,
  },
  {
    file: callsFile,
    test: testFile,
    id: 'allow-swallowed-assert',
    find: 'return rethrows',
    replace: 'return true || rethrows',
    evidence: /\(fail\) .*DBC-4 rejects swallowing invariant assertions/,
  },
  {
    file: flowFile,
    test: testFile,
    id: 'allow-post-use-precondition',
    find: 'if (priorUse !== undefined && !state.initializers.has(asserted.name)) {',
    replace:
      'if (false && priorUse !== undefined && !state.initializers.has(asserted.name)) {',
    evidence:
      /\(fail\) .*DBC-5 rejects preconditions placed after dependent use/,
  },
  {
    file: flowFile,
    test: testFile,
    id: 'allow-uncovered-return-path',
    find: 'if (!valueReturns.some((entry) => entry.covered)) return [];',
    replace:
      'if (true || !valueReturns.some((entry) => entry.covered)) return [];',
    evidence: /\(fail\) .*DBC-6 rejects uncovered successful return paths/,
  },
  {
    file: flowFile,
    test: testFile,
    id: 'allow-unguarded-division',
    find: 'if (!isDivisorGuarded(rhs, bodyText)) {',
    replace: 'if (false && !isDivisorGuarded(rhs, bodyText)) {',
    evidence: /\(fail\) .*DBC-7 rejects unguarded dynamic division/,
  },
  {
    file: stateFile,
    test: testFile,
    id: 'allow-unguarded-state-mutation',
    find: '      !bodyMutatesThis(member.body) ||\n      bodyHasAssert(member.body, hasPresentImport)',
    replace:
      '      true || !bodyMutatesThis(member.body) || bodyHasAssert(member.body, hasPresentImport)',
    evidence: /\(fail\) .*DBC-9 requires stateful class mutations/,
  },
  {
    file: 'platform/build/workspace-cli-harness/scripts/dbc-analyze.ts',
    test: 'scripts/dbc-coverage.test.ts',
    id: 'skip-returned-classes',
    find: 'ts.isClassLike(node)',
    replace: 'ts.isClassDeclaration(node)',
    evidence: /\(fail\) .*state checks include returned classes/,
  },
  {
    file: stateFile,
    test: 'scripts/dbc-coverage.test.ts',
    id: 'skip-unary-updates',
    find: 'ts.isPostfixUnaryExpression(node)',
    replace: 'false',
    evidence: /\(fail\) .*state checks include returned classes/,
  },
  {
    file: regFile,
    test: testFile,
    id: 'allow-spec-only-bypass',
    find: 'return hasSpec && hasVerification;',
    replace: 'return hasSpec || hasVerification;',
    evidence: /\(fail\) .*DBC-11 detects removed assertions/,
  },
];

export const campaign = { entry: import.meta, mutants };
runMutations(campaign);
