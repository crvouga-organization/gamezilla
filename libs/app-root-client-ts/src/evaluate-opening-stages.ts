import type { Timers } from '@pkgs/clock-shared-ts/types';
import { preloadOpening } from '@pkgs/ui-recovery-client-ts/opening';

export async function evaluateOpeningStages(
  document: Document,
  timers: Timers,
  evaluate?: (url: string) => Promise<unknown>,
  name = 'opening-stages'
): Promise<void> {
  for (const stage of preloadOpening(document, name)) {
    for (const entry of stage) {
      await (evaluate ? evaluate(entry.url) : entry.evaluate());
    }
    await new Promise<void>((resolve) => {
      timers.setTimeout(resolve, 0);
    });
  }
}
