// @io-wall-ok environment
import type { IAsyncProperty, IProperty, Parameters } from 'fast-check';
import fc from 'fast-check';

export type AssertPropertyParams = Parameters<unknown> & {
  readonly maxRuns?: number;
};

export function propertyNumRuns(): number {
  const fromEnv = process.env['PBT_NUM_RUNS'];
  const numRuns =
    fromEnv !== undefined && fromEnv.length > 0 ? Number(fromEnv) : 40;
  if (!Number.isSafeInteger(numRuns) || numRuns < 1)
    throw new RangeError('PBT_NUM_RUNS must be a positive safe integer');
  return numRuns;
}

function seedFor(params: AssertPropertyParams | undefined): number | undefined {
  const raw = process.env['FC_SEED'];
  if (raw !== undefined && raw.length > 0) {
    const seed = Number(raw);
    if (
      !/^-?\d+$/.test(raw) ||
      !Number.isSafeInteger(seed) ||
      seed < -2147483648 ||
      seed > 2147483647
    )
      throw new RangeError('FC_SEED must be a signed 32-bit integer');
    return seed;
  }
  return (
    params?.seed ?? (process.env['PBT_RANDOM'] === '1' ? undefined : 424_242)
  );
}

function positiveSafeInt(
  value: number | undefined,
  label: string
): number | undefined {
  if (value !== undefined && (!Number.isSafeInteger(value) || value < 1))
    throw new RangeError(`${label} must be a positive safe integer`);
  return value;
}

function runsFor(params: AssertPropertyParams | undefined): number {
  const explicitRuns = positiveSafeInt(params?.numRuns, 'numRuns');
  const maxRuns = positiveSafeInt(params?.maxRuns, 'maxRuns');
  const budget = propertyNumRuns();
  const base = process.env['PBT_NUM_RUNS']
    ? Math.max(explicitRuns ?? 0, budget)
    : (explicitRuns ?? budget);
  return maxRuns === undefined ? base : Math.min(base, maxRuns);
}

function failureReporterPlugin(
  name: string,
  numRuns: number
): fc.Plugin<unknown> {
  return () => ({
    onAllRunsComplete(result) {
      if (!result.failed) return;
      const cause =
        'errorInstance' in result ? result.errorInstance : undefined;
      throw new Error(
        name +
          '\nReplay with FC_SEED=' +
          String(result.seed) +
          ' PBT_NUM_RUNS=' +
          String(numRuns) +
          ' bun run test\n' +
          fc.defaultReportMessage(result),
        cause === undefined ? undefined : { cause }
      );
    },
  });
}

function propertyPlugins(
  name: string,
  numRuns: number,
  params: AssertPropertyParams | undefined
): fc.Plugin<unknown>[] {
  const rawTimeLimit: unknown =
    params === undefined
      ? undefined
      : Reflect.get(params, 'interruptAfterTimeLimit');
  const interruptAfterTimeLimit =
    typeof rawTimeLimit === 'number' ? rawTimeLimit : undefined;
  return [
    ...(params?.plugins ?? []),
    failureReporterPlugin(name, numRuns),
    ...(interruptAfterTimeLimit !== undefined
      ? [
          fc.interruptAfterTimeLimit(interruptAfterTimeLimit, {
            failOnInterrupt: true,
          }),
        ]
      : []),
  ];
}

export function assertProperty<Ts>(
  name: string,
  property: IProperty<Ts>,
  params?: AssertPropertyParams
): void;
export function assertProperty<Ts>(
  name: string,
  property: IAsyncProperty<Ts>,
  params?: AssertPropertyParams
): Promise<void>;
export function assertProperty<Ts>(
  name: string,
  property: IProperty<Ts> | IAsyncProperty<Ts>,
  params?: AssertPropertyParams
): void | Promise<void> {
  const seed = seedFor(params);
  const numRuns = runsFor(params);
  if (
    params !== undefined &&
    (Reflect.get(params, 'reporter') !== undefined ||
      Reflect.get(params, 'asyncReporter') !== undefined)
  )
    throw new Error('Property reporters cannot override failure handling');
  const { maxRuns: _maxRuns, plugins: _plugins, ...rawFcParams } = params ?? {};
  const fcParams = { ...rawFcParams };
  Reflect.deleteProperty(fcParams, 'interruptAfterTimeLimit');
  const runProperty: fc.IRawProperty<unknown> = property;
  return fc.assert(runProperty, {
    verbose: 1,
    ...fcParams,
    numRuns,
    ...(seed === undefined ? {} : { seed }),
    plugins: propertyPlugins(name, numRuns, params),
  });
}
