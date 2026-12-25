import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  BINDING_KINDS,
  type BindingKind,
  bindingProblems,
  contextEntryProblem,
  specsRootEntryProblem,
} from './spec-kinds';

const DMN: BindingKind = present(
  BINDING_KINDS.find((k) => k.field === 'decisions'),
  'the decision binding kind'
);

describe('specs/ layout', () => {
  test('the root holds contexts and the declared whole-product specs', () => {
    for (const name of [
      'ubiquitous-language.yml',
      'conformance.yaml',
      'product.machine.json',
      'journeys.yaml',
    ]) {
      expect(specsRootEntryProblem(name, false)).toBeNull();
    }
    expect(specsRootEntryProblem('README.md', false)).toContain(
      'specs/README.md: specs/ holds only <context>/ directories'
    );
    expect(specsRootEntryProblem('billing', true)).toBeNull();
    expect(specsRootEntryProblem('notes.txt', false)).toContain(
      'specs/notes.txt: specs/ holds only <context>/ directories'
    );
  });

  test('a context holds only spec kinds that run, flat', () => {
    for (const name of [
      'ubiquitous-language.yml',
      'a.feature',
      'a.qnt',
      'access.dmn',
      'spaces.als',
      'note-delivery.openslo.yaml',
    ]) {
      expect(
        contextEntryProblem('product/billing/specs', name, false)
      ).toBeNull();
    }
    expect(contextEntryProblem('product/billing/specs', 'nested', true)).toBe(
      'product/billing/specs/nested/: product/billing/specs/ is flat — no nested directories'
    );
    expect(
      contextEntryProblem('product/billing/specs', 'README.md', false)
    ).toContain('a context holds only');
    expect(
      contextEntryProblem('product/billing/specs', 'other.yaml', false)
    ).toContain('a context holds only');
  });

  test('grammars and schemas are refused until a runner verifies them', () => {
    for (const name of ['query.ebnf', 'invoice.schema.json']) {
      expect(
        contextEntryProblem('product/billing/specs', name, false)
      ).toContain('no runner verifications');
    }
  });
});

const binding = (path: string, stem: string) => ({
  path,
  text: `bindDecision({ spec: '${stem}', decide: () => 'yes' });`,
});

describe('bindingProblems', () => {
  test('one binding per spec with an entry is clean', () => {
    expect(
      bindingProblems({
        dir: 'product/billing/billing-harness',
        kind: DMN,
        specs: ['product/billing/specs/access.dmn'],
        files: [
          {
            path: 'product/billing/billing-harness/tests/dmn/billing.ts',
            text: "import './access.binding';",
          },
          binding(
            'product/billing/billing-harness/tests/dmn/access.binding.ts',
            'access'
          ),
        ],
        hasEntry: true,
      })
    ).toEqual([]);
  });
});

describe('bindingProblems', () => {
  test('a missing entry, a missing, doubled or stray binding are named', () => {
    const problems = bindingProblems({
      dir: 'product/billing/billing-harness',
      kind: DMN,
      specs: [
        'product/billing/specs/access.dmn',
        'product/billing/specs/refunds.dmn',
      ],
      files: [
        binding(
          'product/billing/billing-harness/tests/dmn/a.binding.ts',
          'refunds'
        ),
        binding(
          'product/billing/billing-harness/tests/dmn/b.binding.ts',
          'refunds'
        ),
        binding(
          'product/billing/billing-harness/tests/dmn/c.binding.ts',
          'gone'
        ),
      ],
      hasEntry: false,
    });
    expect(problems).toEqual([
      'product/billing/billing-harness: runs decision tables (*.dmn) but has no tests/dmn/index.ts loading their bindings',
      "product/billing/specs/access.dmn: no binding — add product/billing/billing-harness/tests/dmn/access.binding.ts with spec: 'access' (tests/dmn/index.ts loads every *.binding.ts)",
      'product/billing/specs/refunds.dmn: bound more than once (product/billing/billing-harness/tests/dmn/a.binding.ts, product/billing/billing-harness/tests/dmn/b.binding.ts)',
      'product/billing/billing-harness/tests/dmn/c.binding.ts: binds decision table "gone", which is not a gone.dmn of a context this package runs',
    ]);
  });

  test('two specs of one package sharing a name are refused', () => {
    expect(
      bindingProblems({
        dir: 'product/play/a',
        kind: DMN,
        specs: ['specs/a/access.dmn', 'specs/b/access.dmn'],
        files: [
          binding('product/play/a/tests/dmn/access.binding.ts', 'access'),
        ],
        hasEntry: true,
      })
    ).toContainEqual(
      'specs/a/access.dmn, specs/b/access.dmn: decision tables of one package share the name "access" — a binding names one'
    );
  });
});
