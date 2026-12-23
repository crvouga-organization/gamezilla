import { analyzeDbc } from './dbc-analyze';
import {
  type AssertTier,
  type ContractAssertion,
  extractContractAssertions,
  listSurvivingFunctions,
  repairContext,
} from './dbc-regression-extract';

export type RegressionFinding = {
  readonly path: string;
  readonly fnKey: string;
  readonly kind:
    | 'removed'
    | 'weakened-predicate'
    | 'weakened-method'
    | 'downgraded-tier';
  readonly message: string;
};

const METHOD_STRENGTH: Readonly<Record<string, number>> = {
  positiveInteger: 5,
  nonNegativeInteger: 4,
  positive: 4,
  integer: 3,
  nonNegative: 3,
  number: 2,
  nonEmptyString: 3,
  string: 2,
  nonEmptyArray: 3,
  array: 2,
  contains: 3,
  enum: 3,
  oneOf: 3,
  equals: 3,
  defined: 1,
};

const METHOD_FAMILIES: Readonly<Record<string, string>> = {
  positiveInteger: 'num',
  nonNegativeInteger: 'num',
  positive: 'num',
  integer: 'num',
  nonNegative: 'num',
  number: 'num',
  nonEmptyString: 'str',
  string: 'str',
  nonEmptyArray: 'arr',
  array: 'arr',
  contains: 'val',
  enum: 'val',
  oneOf: 'val',
  equals: 'val',
  defined: 'val',
};

const TIER_STRENGTH: Readonly<Record<AssertTier, number>> = {
  crash: 4,
  present: 4,
  helper: 3,
  validation: 2,
  hot: 1,
};

function isPredicateWeakened(before: string, after: string): boolean {
  if (before === after) return false;
  if (before.replaceAll(' > ', ' >= ') === after) return true;
  if (before.replaceAll(' < ', ' <= ') === after) return true;
  const beforeConj = before.split(' && ').map((p) => p.trim());
  const afterConj = after.split(' && ').map((p) => p.trim());
  if (
    beforeConj.length > afterConj.length &&
    afterConj.every((part) => beforeConj.includes(part))
  ) {
    return true;
  }
  const beforeDisj = before.split(' || ').map((p) => p.trim());
  const afterDisj = after.split(' || ').map((p) => p.trim());
  return (
    afterDisj.length > beforeDisj.length &&
    beforeDisj.every((part) => afterDisj.includes(part))
  );
}

function isMethodWeakened(before: string, after: string): boolean {
  if (before === after) return false;
  const famA = METHOD_FAMILIES[before];
  const famB = METHOD_FAMILIES[after];
  if (famA === undefined || famA !== famB) return false;
  return (METHOD_STRENGTH[after] ?? 0) < (METHOD_STRENGTH[before] ?? 0);
}

function groupByFunction(
  list: readonly ContractAssertion[]
): ReadonlyMap<string, readonly ContractAssertion[]> {
  const map = new Map<string, ContractAssertion[]>();
  for (const item of list) {
    const bucket = map.get(item.fnKey) ?? [];
    bucket.push(item);
    map.set(item.fnKey, bucket);
  }
  return map;
}

function compareSameTarget(
  path: string,
  fnKey: string,
  oldAssert: ContractAssertion,
  candidate: ContractAssertion
): RegressionFinding | undefined {
  if (TIER_STRENGTH[candidate.tier] < TIER_STRENGTH[oldAssert.tier]) {
    return {
      path,
      fnKey,
      kind: 'downgraded-tier',
      message: `${fnKey} downgraded assertion tier from ${oldAssert.tier} to ${candidate.tier} on \`${oldAssert.predicate}\``,
    };
  }
  return isMethodWeakened(oldAssert.method, candidate.method)
    ? {
        path,
        fnKey,
        kind: 'weakened-method',
        message: `${fnKey} weakened assertion method from ${oldAssert.method} to ${candidate.method} on \`${oldAssert.predicate}\``,
      }
    : undefined;
}

function isSplitStrengthening(
  oldAssert: ContractAssertion,
  afterAll: readonly ContractAssertion[],
  beforeCount: number
): boolean {
  if (afterAll.length <= beforeCount) return false;
  return afterAll.some(
    (entry) =>
      entry.tier === oldAssert.tier &&
      entry.method !== 'ok' &&
      oldAssert.predicate.includes(entry.predicate)
  );
}

function isHoistedPresent(
  oldAssert: ContractAssertion,
  remaining: ContractAssertion[]
): boolean {
  if (oldAssert.method !== 'present') return false;
  const idx = remaining.findIndex((item) => item.method === 'present');
  if (idx < 0) return false;
  remaining.splice(idx, 1);
  return true;
}

function isRefactoredEqualOrStronger(
  oldAssert: ContractAssertion,
  remaining: ContractAssertion[],
  afterAll: readonly ContractAssertion[],
  beforeCount: number
): boolean {
  if (isHoistedPresent(oldAssert, remaining)) return true;
  if (afterAll.length < beforeCount) return false;
  if (oldAssert.isTautology) {
    const idx = remaining.findIndex(
      (item) => TIER_STRENGTH[item.tier] >= TIER_STRENGTH[oldAssert.tier]
    );
    if (idx >= 0) {
      remaining.splice(idx, 1);
      return true;
    }
  }
  if (oldAssert.method === 'ok') {
    const idx = remaining.findIndex(
      (item) =>
        item.tier === oldAssert.tier &&
        item.method !== 'ok' &&
        (oldAssert.predicate.includes(item.predicate) ||
          item.method === 'inRange')
    );
    if (idx >= 0) {
      remaining.splice(idx, 1);
      return true;
    }
  }
  return false;
}

function isPostconditionRename(
  oldAssert: ContractAssertion,
  remaining: ContractAssertion[],
  afterCount: number,
  beforeCount: number
): boolean {
  if (afterCount < beforeCount) return false;
  const idx = remaining.findIndex(
    (item) =>
      item.method === oldAssert.method &&
      TIER_STRENGTH[item.tier] >= TIER_STRENGTH[oldAssert.tier]
  );
  if (idx < 0) return false;
  remaining.splice(idx, 1);
  return true;
}

function matchWeakenedOrMissing(input: {
  readonly path: string;
  readonly fnKey: string;
  readonly oldAssert: ContractAssertion;
  readonly remaining: ContractAssertion[];
  readonly afterAll: readonly ContractAssertion[];
  readonly beforeCount: number;
  readonly repairedPostcondition: boolean;
}): RegressionFinding | undefined {
  const { path, fnKey, oldAssert, remaining, afterAll, beforeCount } = input;
  const weakenedIdx = remaining.findIndex(
    (item) =>
      item.method === oldAssert.method &&
      isPredicateWeakened(oldAssert.predicate, item.predicate)
  );
  if (weakenedIdx >= 0) {
    const candidate = remaining.splice(weakenedIdx, 1)[0];
    if (
      candidate === undefined ||
      isSplitStrengthening(oldAssert, afterAll, beforeCount)
    ) {
      return undefined;
    }
    return {
      path,
      fnKey,
      kind: 'weakened-predicate',
      message: `${fnKey} weakened assertion predicate from \`${oldAssert.predicate}\` to \`${candidate.predicate}\``,
    };
  }
  if (
    isRefactoredEqualOrStronger(oldAssert, remaining, afterAll, beforeCount) ||
    (input.repairedPostcondition &&
      isPostconditionRename(oldAssert, remaining, afterAll.length, beforeCount))
  ) {
    return undefined;
  }
  return {
    path,
    fnKey,
    kind: 'removed',
    message: `${fnKey} removed assertion \`${oldAssert.method}(${oldAssert.predicate})\``,
  };
}

function matchSingleAssertion(input: {
  readonly path: string;
  readonly fnKey: string;
  readonly oldAssert: ContractAssertion;
  readonly remaining: ContractAssertion[];
  readonly afterAll: readonly ContractAssertion[];
  readonly beforeCount: number;
  readonly repairedPostcondition: boolean;
}): RegressionFinding | undefined {
  const { path, fnKey, oldAssert, remaining } = input;
  const exactIdx = remaining.findIndex(
    (item) =>
      item.method === oldAssert.method &&
      item.predicate === oldAssert.predicate &&
      item.tier === oldAssert.tier
  );
  if (exactIdx >= 0) {
    remaining.splice(exactIdx, 1);
    return undefined;
  }
  const sameTargetIdx = remaining.findIndex(
    (item) => item.predicate === oldAssert.predicate
  );
  if (sameTargetIdx >= 0) {
    const candidate = remaining.splice(sameTargetIdx, 1)[0];
    return candidate === undefined
      ? undefined
      : compareSameTarget(path, fnKey, oldAssert, candidate);
  }
  return matchWeakenedOrMissing(input);
}

function compareFunctionAssertions(input: {
  readonly path: string;
  readonly fnKey: string;
  readonly before: readonly ContractAssertion[];
  readonly after: readonly ContractAssertion[];
  readonly repairedLines: ReadonlySet<number>;
  readonly repairedPostcondition: boolean;
}): readonly RegressionFinding[] {
  const findings: RegressionFinding[] = [];
  const remaining = [...input.after];
  for (const oldAssert of input.before) {
    if (input.repairedLines.has(oldAssert.line)) continue;
    const hit = matchSingleAssertion({
      path: input.path,
      fnKey: input.fnKey,
      oldAssert,
      remaining,
      afterAll: input.after,
      beforeCount: input.before.length,
      repairedPostcondition: input.repairedPostcondition,
    });
    if (hit !== undefined) findings.push(hit);
  }
  return findings;
}

export function hasSpecAndVerificationEvidence(
  changedPaths: readonly string[]
): boolean {
  const hasSpec = changedPaths.some(
    (p) => p.startsWith('specs/') || p.endsWith('.feature')
  );
  const hasVerification = changedPaths.some(
    (p) =>
      p.includes('/tests/') ||
      /\.test\.[cm]?[jt]sx?$/.test(p) ||
      p.endsWith('scripted-mutants.ts')
  );
  return hasSpec && hasVerification;
}

export function detectContractRegressions(input: {
  readonly path: string;
  readonly beforeText: string;
  readonly afterText: string;
  readonly changedPaths?: readonly string[];
}): readonly RegressionFinding[] {
  if (
    input.changedPaths !== undefined &&
    hasSpecAndVerificationEvidence(input.changedPaths)
  ) {
    return [];
  }
  const afterClean = analyzeDbc(input.path, input.afterText).length === 0;
  const repair = afterClean
    ? repairContext(input.path, input.beforeText)
    : { lines: new Set<number>(), postconditionFns: new Set<string>() };
  const before = groupByFunction(
    extractContractAssertions(input.path, input.beforeText)
  );
  const after = groupByFunction(
    extractContractAssertions(input.path, input.afterText)
  );
  const surviving = listSurvivingFunctions(input.path, input.afterText);
  const findings: RegressionFinding[] = [];
  for (const [fnKey, beforeList] of before) {
    if (!surviving.has(fnKey)) continue;
    findings.push(
      ...compareFunctionAssertions({
        path: input.path,
        fnKey,
        before: beforeList,
        after: after.get(fnKey) ?? [],
        repairedLines: repair.lines,
        repairedPostcondition: repair.postconditionFns.has(fnKey),
      })
    );
  }
  return findings;
}
