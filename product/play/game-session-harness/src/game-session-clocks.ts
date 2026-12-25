import type { GameSessionSide } from '@product/game-session-shared/game-session-state';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { bringToFront } from '@product/test-world-harness/observations';

export function readGameSessionTime(s: ProductHarness): number {
  return s.harness.clock.now();
}

export async function readGameSessionSeconds(
  s: ProductHarness,
  actor: string,
  side: GameSessionSide
): Promise<number> {
  await bringToFront(s, actor);
  const text = await (await actorUi(s, actor))
    .get(`game-session-${side}-clock`)
    .text();
  const parts = /^(\d+):(\d{2})$/.exec(text ?? '');
  if (parts === null)
    throw new Error(`${actor} sees no ${side} clock: ${text}`);
  return Number(parts[1]) * 60 + Number(parts[2]);
}
