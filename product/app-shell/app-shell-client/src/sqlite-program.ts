import { runLocalSchemaProgram } from '@platform/sync-engine-client/run-merge-program';
import { localSchema } from '@product/app-shell-shared/local-schema';
import {
  ATTEMPT_SUMMARY,
  summarizePosition,
} from '@product/game-puzzle-client/attempt-summary';
import {
  prepare as prepareMerge,
  run as runMerge,
} from './sqlite-merge-program';

export function prepare(input: Parameters<typeof prepareMerge>[0]) {
  return prepareMerge(input);
}

export async function run(
  tx: Parameters<typeof runMerge>[0],
  input: Parameters<typeof runMerge>[1]
) {
  if (!('work' in input) || input.work.kind !== 'schema')
    return runMerge(tx, input);
  return runLocalSchemaProgram(tx, input, localSchema, runMerge);
}

export function watchProjection(name: string) {
  return name === ATTEMPT_SUMMARY ? summarizePosition : undefined;
}
