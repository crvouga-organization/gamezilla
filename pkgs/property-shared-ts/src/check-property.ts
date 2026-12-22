import type { IAsyncProperty, RunDetails } from 'fast-check';
import fc from 'fast-check';

export const PINNED_SEED = 424_242;
export const PINNED_RUNS = 40;

export type SeededCheck<Ts> = {
  readonly seed: number;
  readonly numRuns: number;
  readonly examples?: Ts[];
};

export function positiveSafeInt(
  value: number | undefined,
  label: string
): number | undefined {
  if (value !== undefined && (!Number.isSafeInteger(value) || value < 1))
    throw new RangeError(`${label} must be a positive safe integer`);
  return value;
}

export async function checkSeededProperty<Ts>(
  property: IAsyncProperty<Ts>,
  params: SeededCheck<Ts>
): Promise<RunDetails<Ts>> {
  if (!Number.isSafeInteger(params.seed))
    throw new RangeError('seed must be a safe integer');
  positiveSafeInt(params.numRuns, 'numRuns');
  return fc.check(property, { ...params, verbose: 0 });
}
