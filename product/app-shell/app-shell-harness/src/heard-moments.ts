import type { ProductHarness } from '@product/test-world-harness/harness';
import { cuesHeardSinceBoundary } from '@product/test-world-harness/sounds-preference';

export type HeardCue = Awaited<
  ReturnType<typeof cuesHeardSinceBoundary>
>[number];

export async function heardCue(
  s: ProductHarness,
  actor: string,
  cue: HeardCue
): Promise<boolean> {
  return (await cuesHeardSinceBoundary(s, actor)).includes(cue);
}

export async function timesHeard(
  s: ProductHarness,
  actor: string,
  cue: HeardCue
): Promise<number> {
  return (await cuesHeardSinceBoundary(s, actor)).filter(
    (heard) => heard === cue
  ).length;
}
