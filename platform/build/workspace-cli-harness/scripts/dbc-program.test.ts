import { expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { removeTree } from '@platform/fs-server/remove-tree';
import ts from 'typescript';
import { analyzePackageTypes } from './dbc-program';
import { asksForTypes } from './dbc-type-check';

const PACKAGE = 'product/play/demo-shared';
const SOURCE = `${PACKAGE}/src/sample.ts`;

const OUTCOME = "export type Outcome = 'win' | 'loss';\n";

const SILENT_DEFAULT = [
  "import type { Outcome } from './outcome';",
  'export function points(outcome: Outcome): number {',
  '  switch (outcome) {',
  "    case 'win':",
  '      return 1;',
  "    case 'loss':",
  '      return 0;',
  '    default:',
  '      return -1;',
  '  }',
  '}',
].join('\n');

const NO_DEFAULT = SILENT_DEFAULT.replace('    default:\n', '').replace(
  '      return -1;\n',
  ''
);

function analyzeFiles(files: Readonly<Record<string, string>>): {
  readonly found: readonly string[];
  readonly compiled: readonly string[];
} {
  const cache = join(import.meta.dirname, '../.cache');
  mkdirSync(cache, { recursive: true });
  const root = mkdtempSync(join(cache, 'dbc-program-'));
  const read = spyOn(ts.sys, 'readFile');
  try {
    mkdirSync(join(root, PACKAGE, 'src'), { recursive: true });
    mkdirSync(join(root, PACKAGE, 'tests'), { recursive: true });
    writeFileSync(
      join(root, PACKAGE, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: { strict: true, target: 'esnext', types: [] },
        include: ['src', 'tests'],
      })
    );
    for (const [path, text] of Object.entries(files))
      writeFileSync(join(root, PACKAGE, path), text);
    const found = analyzePackageTypes(root, PACKAGE).map(
      ({ path, finding }) => `${path}:${finding.line} ${finding.rule}`
    );
    const compiled = Object.keys(files).filter((file) =>
      read.mock.calls.some(([path]) => path.endsWith(`${PACKAGE}/${file}`))
    );
    return { found, compiled };
  } finally {
    read.mockRestore();
    removeTree(root, { whenLocked: 'leave' });
  }
}

test('a silent default is reported when its union is declared in a file that asks nothing', () => {
  expect(
    analyzeFiles({
      'src/outcome.ts': OUTCOME,
      'src/points.ts': SILENT_DEFAULT,
    })
  ).toEqual({
    found: [`${PACKAGE}/src/points.ts:8 DBC-10-EXHAUSTIVE-UNION`],
    compiled: ['src/outcome.ts', 'src/points.ts'],
  });
});

test('a package whose production code asks nothing is never compiled', () => {
  expect(
    analyzeFiles({
      'src/outcome.ts': OUTCOME,
      'src/points.ts': NO_DEFAULT,
      'tests/points.test.ts': SILENT_DEFAULT.replace('./', '../src/'),
    })
  ).toEqual({ found: [], compiled: [] });
});

test.each([
  ['a silent default', SILENT_DEFAULT],
  ['a hot narrowing', "hotAssert().defined(x, 'x');"],
  ['a plain value', "assert.ok(ready, 'ready');"],
  ['a call', "assert.ok(isReady(), 'ready');"],
  ['a negation', "assert.ok(!ready, 'ready');"],
  ['a literal', "assert.ok(true, 'ready');"],
  ['a value beside a comparison', "assert.ok(a < b || ready, 'ready');"],
  ['a fallback', "assert.ok((a < b) ?? ready, 'ready');"],
  ['a comma', "assert.ok((a < b, ready), 'ready');"],
])('%s asks for types', (_name, text) => {
  expect(asksForTypes(SOURCE, text)).toBe(true);
});

test.each([
  ['a switch with no default', NO_DEFAULT],
  ['a default that throws', 'switch (x) { default: throw new Error("x"); }'],
  ['a default that asserts', 'switch (x) { default: assert.never(x, "x"); }'],
  ['a hot comparison', "hotAssert().ok(a < b, 'order');"],
  ['a hot property', "hotAssert().defined(a.b, 'b');"],
  ['a comparison', "assert.ok(a < b, 'order');"],
  ['joined comparisons', "assert.ok((a < b && b != c) || 'k' in d, 'order');"],
  ['a class check', "assert.ok(a instanceof Error, 'error');"],
  ['another receiver', "response.ok(ready, 'ready');"],
])('%s does not ask for types', (_name, text) => {
  expect(asksForTypes(SOURCE, text)).toBe(false);
});

test('test files never ask for types', () => {
  expect(asksForTypes(`${PACKAGE}/tests/a.test.ts`, SILENT_DEFAULT)).toBe(
    false
  );
});
