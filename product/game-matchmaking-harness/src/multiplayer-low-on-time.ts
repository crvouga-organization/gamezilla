import { actorUi } from '@product/app-harness/actor-ui';
import type { ProductHarness } from '@product/app-harness/harness';
import { bringToFront } from '@product/app-harness/observations';
import { soundSourceKey } from '@product/app-harness/sound-source';
import { soundUrlsForEvent } from '@platform/sounds-shared/sound-evidence';

export async function shownMultiplayerClockLow(
  s: ProductHarness,
  actor: string,
  side: 'white' | 'black'
): Promise<boolean | null> {
  await bringToFront(s, actor);
  const clock = (await actorUi(s, actor)).get(`multiplayer-${side}-clock`);
  if (!(await clock.isVisible())) return null;
  return (await clock.attribute('data-low')) === 'true';
}

export async function lowOnTimeWarningsHeard(
  s: ProductHarness,
  actor: string
): Promise<number> {
  const device = s.actors.get(actor)?.device;
  if (device === undefined) throw new Error(`Missing sound device: ${actor}`);
  const warnings = new Set(
    soundUrlsForEvent('game.low-on-time').map(soundSourceKey)
  );
  return (await device.playedAudioSources()).filter(
    (source) =>
      typeof source === 'string' && warnings.has(soundSourceKey(source))
  ).length;
}
