import { isHostLimit } from '@platform/gherkin-shared/failure';
import { createLogger } from '@platform/logger-shared/logger';
import type { QuintWorld, TraceContext } from '@platform/quint-shared/registry';
import { setQuintWorld } from '@platform/quint-shared/registry';
import type { OpenHarnessOptions } from './mode';
import type { OpenHarness } from './open-harness';
import { traceCalls } from './trace-calls';

type QuintHarnessWorld = {
  readonly s: OpenHarness;
  readonly quiet: OpenHarness;
  readonly ctx: TraceContext;
  readonly memo: Map<string, unknown>;
  readonly calls: string[];
};

const SETTLE_MS = 15_000;
const SETTLE_STEP_MS = 100;
const settleLogger = createLogger({
  name: 'harness-quint-world',
  now: () => 0,
});

export function useQuintHarness(
  openHarness: (options?: OpenHarnessOptions) => Promise<OpenHarness>,
  variants?: QuintWorld<QuintHarnessWorld>['variants']
): void {
  setQuintWorld<QuintHarnessWorld>({
    variants,
    create: async (ctx) => {
      const calls: string[] = [];
      const opened = await openHarness();
      return {
        s: traceCalls(opened, calls),
        quiet: opened,
        ctx,
        memo: new Map(),
        calls,
      };
    },
    dispose: (w) => w.quiet[Symbol.asyncDispose](),
    calls: (w) => w.calls,
    isHostLimit,
    settle: async (w, matches, opts) => {
      await w.quiet
        .until(() => matches(), {
          maxMs: SETTLE_MS,
          stepMs: opts.stepMs ?? SETTLE_STEP_MS,
        })
        .catch((error: unknown) => {
          settleLogger.debug('quint world settle stopped before matching', {
            cause: String(error),
          });
        });
    },
  });
}
