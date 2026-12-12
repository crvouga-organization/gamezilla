// @io-wall-ok environment
import type { IAsyncProperty, IProperty, Parameters } from 'fast-check';
import fc from 'fast-check';

export type AssertPropertyParams = Parameters<unknown>;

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

function runsFor(params: AssertPropertyParams | undefined): number {
  if (
    params?.numRuns !== undefined &&
    (!Number.isSafeInteger(params.numRuns) || params.numRuns < 1)
  )
    throw new RangeError('numRuns must be a positive safe integer');
  const budget = propertyNumRuns();
  const requested = process.env['PBT_NUM_RUNS'];
  if (requested !== undefined && requested.length > 0) {
    return Math.max(params?.numRuns ?? 0, budget);
  }
  return params?.numRuns ?? budget;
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
  if (params?.reporter || params?.asyncReporter)
    throw new Error('Property reporters cannot override failure handling');
  return fc.assert(property, {
    verbose: 1,
    ...params,
    numRuns,
    markInterruptAsFailure: true,
    ...(seed === undefined ? {} : { seed }),
    reporter(result) {
      if (!result.failed) return;
      throw new Error(
        name +
          '\nReplay with FC_SEED=' +
          String(result.seed) +
          ' PBT_NUM_RUNS=' +
          String(numRuns) +
          ' bun run test\n' +
          fc.defaultReportMessage(result),
        { cause: result.errorInstance }
      );
    },
  });
}
