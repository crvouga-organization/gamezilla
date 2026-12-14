import type { Timers } from '@pkgs/clock-shared-ts/types';
import { preloadOpening } from '@pkgs/ui-recovery-client-ts/opening';

export async function evaluateOpeningStages(
  document: Document,
  timers: Timers,
  evaluate?: (url: string) => Promise<unknown>,
  options: {
    readonly name?: string;
    readonly yieldTask?: () => Promise<void>;
  } = {}
): Promise<void> {
  for (const stage of preloadOpening(document, options.name)) {
    for (const entry of stage) {
      await (evaluate ? evaluate(entry.url) : entry.evaluate());
    }
    if (options.yieldTask) await options.yieldTask();
    else await new Promise<void>((resolve) => timers.setTimeout(resolve, 0));
  }
}
