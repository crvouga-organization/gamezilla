import { POPULATION_OPERATION_REJECTIONS } from '@product/synthetic-population-shared/population-operations';
import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import {
  type OperationOutcome,
  validateSync,
} from '@platform/sync-engine-results-shared/operation-outcome';
import type {
  AnyServerMutation,
  MutateResult,
  Mutation,
  ServerMutation,
} from '@platform/sync-engine-shared/mutations-types';
import type {
  OperationSelection,
  OperationWatch,
} from '@platform/sync-engine-snapshots-client/operation-observer';

export const POPULATION_OPERATION_WAIT_MS = 30_000;

export type PopulationOperationFailure =
  | 'offline'
  | 'not_found'
  | 'conflict'
  | 'refused'
  | 'unresolved'
  | 'pending'
  | 'failed';

export class PopulationOperationError extends Error {
  constructor(readonly failure: PopulationOperationFailure) {
    assert.nonEmptyString(
      failure,
      'population operation failure kind must be non-empty'
    );
    super(`population operation: ${failure}`);
    this.name = 'PopulationOperationError';
  }
}

export type PopulationOperationDeps = {
  readonly mutate: <A>(m: Mutation<A>, args: A) => Promise<MutateResult>;
  readonly openOperation: (
    def: AnyServerMutation,
    selection: OperationSelection
  ) => OperationWatch<unknown>;
  readonly timers: Timers;
  readonly waitMs?: number;
};

function failure(kind: PopulationOperationFailure): PopulationOperationError {
  return new PopulationOperationError(kind);
}

function isSettled(outcome: OperationOutcome<unknown>): boolean {
  return (
    outcome.phase !== 'queued' &&
    outcome.phase !== 'accepted' &&
    outcome.phase !== 'retrying'
  );
}

function untilSettled<R>(
  watch: OperationWatch<R>,
  deps: Pick<PopulationOperationDeps, 'timers' | 'waitMs'>
): Promise<OperationOutcome<R>> {
  return new Promise((resolve, reject) => {
    let stop: () => void = () => undefined;
    const timer = deps.timers.setTimeout(() => {
      stop();
      reject(failure('pending'));
    }, deps.waitMs ?? POPULATION_OPERATION_WAIT_MS);
    const check = (): void => {
      const outcome = watch.getSnapshot();
      if (outcome === null || outcome === undefined || !isSettled(outcome))
        return;
      deps.timers.clearTimeout(timer);
      stop();
      resolve(outcome);
    };
    stop = watch.subscribe(check);
    check();
  });
}

function rejectionOf(code: string): PopulationOperationFailure {
  if (code === POPULATION_OPERATION_REJECTIONS.userNotFound) return 'not_found';
  if (code === POPULATION_OPERATION_REJECTIONS.configurationChanged)
    return 'conflict';
  return 'refused';
}

function resultOf<R>(
  def: ServerMutation<string, unknown, R>,
  value: unknown
): R {
  const parsed = validateSync(def.result, value);
  if (!parsed.ok) throw failure('failed');
  return parsed.value;
}

export async function runPopulationOperation<R>(
  deps: PopulationOperationDeps,
  def: ServerMutation<string, unknown, R>,
  args: unknown
): Promise<R> {
  const submitted = await deps.mutate(def, args);
  if (!submitted.ok)
    throw failure(
      submitted.failures.some((entry) => entry.code === 'OFFLINE')
        ? 'offline'
        : 'refused'
    );
  const outcome = await untilSettled(
    deps.openOperation(def, { mutationId: submitted.mutationId }),
    deps
  );
  if (outcome.phase === 'succeeded') return resultOf(def, outcome.result);
  if (outcome.phase === 'rejected') throw failure(rejectionOf(outcome.code));
  if (outcome.phase === 'unresolved') throw failure('unresolved');
  throw failure('failed');
}
