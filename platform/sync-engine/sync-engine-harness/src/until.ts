import type { Read } from '@platform/test-runtime-shared/effect';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import type { Run } from '@platform/test-runtime-shared/run-types';
import type { SyncHarness } from './scenario-system';

const EXAMPLE_STEP_MS = 25;

export type UntilExampleOpts = {
  readonly stepMs?: number;
  readonly maxMs?: number;
  readonly pred?: (value: JsonValue) => boolean;
};

export async function untilExample<T extends JsonValue>(
  s: Run<SyncHarness>,
  read: Read<SyncHarness, [], T>,
  opts?: UntilExampleOpts
): Promise<T> {
  return s.until(read, {
    stepMs: opts?.stepMs ?? EXAMPLE_STEP_MS,
    ...(opts?.maxMs !== undefined ? { maxMs: opts.maxMs } : {}),
    ...(opts?.pred !== undefined ? { pred: opts.pred } : {}),
  });
}
