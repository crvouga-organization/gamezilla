import {
  type Mutant,
  runMutations,
  type ScriptedCampaign,
} from '@platform/property-shared/mutation-runner';

const assertFile = 'platform/std/assert-shared/src/assert.ts';
const crashFile = 'platform/std/assert-shared/src/crash.ts';
const observerFile = 'platform/std/assert-shared/src/crash-observer.ts';
const presentFile = 'platform/std/assert-shared/src/present.ts';
const testFile = 'tests/assert.test.ts';
const presentTest = 'tests/present.test.ts';

const mutants: readonly Mutant[] = [
  {
    file: assertFile,
    test: testFile,
    id: 'ok-skips-false',
    find: "if (condition || this.errorMode === 'noop') return;",
    replace: 'if (condition || !condition) return;',
    evidence: /\(fail\) .*enforces ok, fail, and never/,
  },
  {
    file: assertFile,
    test: testFile,
    id: 'contains-array-bypass',
    find: 'if (Array.prototype.includes.call(collection, value)) return;',
    replace: 'if (collection.length >= 0) return;',
    evidence: /\(fail\) .*enforces contains for arrays and sets/,
  },
  {
    file: assertFile,
    test: testFile,
    id: 'contains-set-bypass',
    find: 'if (Set.prototype.has.call(collection, value)) return;',
    replace: 'if (collection.size >= 0) return;',
    evidence: /\(fail\) .*enforces contains for arrays and sets/,
  },
  {
    file: assertFile,
    test: testFile,
    id: 'positive-allows-zero',
    find: "typeof value === 'number' && Number.isFinite(value) && value > 0",
    replace:
      "typeof value === 'number' && Number.isFinite(value) && value >= 0",
    evidence: /\(fail\) .*enforces numeric, range, and boundedLength/,
  },
  {
    file: assertFile,
    test: testFile,
    id: 'in-range-upper-bound-off',
    find: 'value >= min &&\n        value <= max',
    replace: 'value >= min &&\n        value <= max + 1',
    evidence: /\(fail\) .*enforces numeric, range, and boundedLength/,
  },
  {
    file: assertFile,
    test: testFile,
    id: 'bounded-length-off-by-one',
    find: 'value.length <= maxLength',
    replace: 'value.length <= maxLength + 1',
    evidence: /\(fail\) .*enforces numeric, range, and boundedLength/,
  },
  {
    file: crashFile,
    test: testFile,
    id: 'crash-allows-returning-handler',
    find: 'h.crash(message, context);\n        throw new AssertCrashError(message, context);',
    replace: 'h.crash(message, context);\n        return;',
    evidence: /\(fail\) .*guarantees fail-closed crash dispatch/,
  },
  {
    file: observerFile,
    test: testFile,
    id: 'crash-tells-no-observer',
    find: 'for (const observe of observers) observe(crash);',
    replace: 'void crash;',
    evidence: /\(fail\) .*every observer hears every crash once/,
  },
  {
    file: observerFile,
    test: testFile,
    id: 'crash-observer-never-stops',
    find: 'observers.delete(observer);',
    replace: 'observers.has(observer);',
    evidence: /\(fail\) .*every observer hears every crash once/,
  },
  {
    file: observerFile,
    test: testFile,
    id: 'crash-observer-keeps-the-crashes',
    find: 'stopHearing();',
    replace: 'void stopHearing;',
    evidence: /\(fail\) .*others handle crashes again afterwards/,
  },
  {
    file: presentFile,
    test: presentTest,
    id: 'present-allows-null',
    find: 'if (value !== null && value !== undefined) return value;',
    replace: 'if (value !== undefined) return value as NonNullable<T>;',
    evidence: /\(fail\) .*throws naming what was missing/,
  },
];

export const campaign = {
  poolId: 'assert-root-shared-ts',
  entry: import.meta,
  mutants,
} satisfies ScriptedCampaign;
runMutations(campaign);
