import type { Timers } from '@platform/clock-shared/types';
import { preloadOpening } from '@platform/ui-recovery-client/opening';

export async function evaluateOpeningStages(
  document: Document,
  timers: Timers,
  evaluate?: (url: string) => Promise<unknown>,
  options: {
    readonly name?: string;
    readonly arrives?: (url: string) => Promise<void>;
    readonly yieldTask?: () => Promise<void>;
  } = {}
): Promise<void> {
  for (const stage of preloadOpening(document, options.name, options.arrives)) {
    for (const entry of stage) {
      await (evaluate ? evaluate(entry.url) : entry.evaluate());
    }
    if (options.yieldTask) await options.yieldTask();
    else await new Promise<void>((resolve) => timers.setTimeout(resolve, 0));
  }
}
