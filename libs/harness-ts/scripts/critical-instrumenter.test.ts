import { expect, test } from 'bun:test';
import { criticalInstrumenter } from './critical-instrumenter';

test('instrumentation preserves the declaration lines of shared contract tests', () => {
  const code = [
    "import {test} from 'bun:test';",
    'export function register() {',
    "  test('first', () => { const n=1; if(n) return; });",
    '',
    "  test('second', () => {});",
    '}',
  ];
  const compiled = criticalInstrumenter()
    .instrumentSync(code.join('\n'), 'shared-contract.ts')
    .split('\n');
  expect(compiled[2]).toContain("test('first'");
  expect(compiled[4]).toContain("test('second'");
});
