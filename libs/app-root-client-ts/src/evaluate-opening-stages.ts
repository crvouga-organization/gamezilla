import type { Timers } from '@pkgs/clock-shared-ts/types';
import { preloadOpening } from '@pkgs/ui-recovery-client-ts/opening';

export async function evaluateOpeningStages(
  document: Document,
  timers: Timers,
  evaluate?: (url: string) => Promise<unknown>
): Promise<void> {
  const stages = preloadOpening(document);
  for (const stage of stages) {
    await (evaluate ? evaluate(stage.url) : stage.evaluate());
    await new Promise<void>((resolve) => {
      timers.setTimeout(resolve, 0);
    });
  }
}
