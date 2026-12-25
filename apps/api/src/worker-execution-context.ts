import type { ExecutionContext } from '@product/app-root-shared/worker-handler';

export type HonoExecutionContext = {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
  props: undefined;
};

export function toHonoExecutionContext(
  ctx: ExecutionContext
): HonoExecutionContext {
  return {
    waitUntil: (promise) => ctx.waitUntil(promise),
    passThroughOnException: () => ctx.passThroughOnException(),
    props: undefined,
  };
}
